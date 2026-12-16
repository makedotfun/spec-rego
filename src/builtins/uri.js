// L072-uri: uri.parse, uri.is_valid (Go's net/url). Its row is in DESIGN.md "Leaves".
//
// OPA's uri.parse is url.Parse plus a projection: only the non-empty scheme, hostname, port, path, raw_path,
// raw_query and fragment are reported (userinfo and opaque data are validated but dropped, so a mailto: URI
// reports just its scheme). raw_path is Go's RawPath, or the decoded path when RawPath is empty because the
// default escaping already matched, which is why "/a%21b" reports raw_path "/a!b" while "/a%2Fb" keeps its
// spelling. uri.is_valid is url.Parse succeeding on a non-empty string. Parse errors keep Go's wording and its
// quoting, wrapped as `parse "<url>": <detail>`; the quoted url drops the fragment unless the fragment itself
// is what failed, as Go's Parse does. Host parsing is the current strict form: a bracketed host must be a
// valid IPv6 literal (netip.ParseAddr, zone included), a reg-name host may not contain a second colon (the
// postgres schemes excepted), and percent-escapes in a host may only encode non-ASCII bytes (or %25).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { objectOf } from '../core/value.js';
import { parseAddr } from './uri/addr.js';

// A parse failure: Go's detail text, and whether the fragment is to blame (it decides the quoted url).
class ParseFailure extends Error {
  constructor(detail, fragment = false) {
    super(detail);
    this.fragment = fragment;
  }
}
const fail = (detail, fragment) => {
  throw new ParseFailure(detail, fragment);
};

// The UTF-8 bytes of a string, a lone surrogate becoming U+FFFD as Go's JSON reading of it would.
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

// The string of UTF-8 bytes, each invalid byte becoming U+FFFD, as Go's JSON encoding of such a string writes it.
function bytesText(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const len = b < 0x80 ? 1 : b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
    let cp = len === 0 ? -1 : b & [0, 0x7f, 0x1f, 0x0f, 0x07][len];
    for (let j = 1; j < len && cp >= 0; j += 1) {
      const c = bytes[i + j];
      cp = c >= 0x80 && c <= 0xbf ? (cp << 6) | (c & 0x3f) : -1;
    }
    const floor = [0, 0, 0x80, 0x800, 0x10000][len];
    if (cp < floor || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += '\ufffd';
      i += 1;
    } else {
      out += String.fromCodePoint(cp);
      i += len;
    }
  }
  return out;
}

const isHex = (c) => (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
const hexVal = (c) => parseInt(c, 16);
// Go's shouldEscape for encodeHost/encodeZone, inverted: the ASCII a host may hold unescaped.
const HOST_OK = new Set("!$&'()*+,;=<>[]-_.~:");
const hostByteOk = (b) => b >= 0x80 || /[A-Za-z0-9]/.test(String.fromCharCode(b)) || HOST_OK.has(String.fromCharCode(b));

// Go's unescape in mode 'path' | 'fragment' | 'user' | 'host' | 'zone': {text, bytes} of the decoded form.
function unescape(s, mode) {
  const bytes = [];
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c !== '%') {
      if ((mode === 'host' || mode === 'zone') && c.codePointAt(0) < 0x80 && !hostByteOk(c.charCodeAt(0))) {
        fail(`invalid character ${quote(c)} in host name`);
      }
      bytes.push(...utf8Bytes(c));
      continue;
    }
    const esc = s.slice(i, i + 3);
    if (esc.length < 3 || !isHex(esc[1]) || !isHex(esc[2])) fail(`invalid URL escape ${quote(esc)}`);
    const v = hexVal(esc[1]) * 16 + hexVal(esc[2]);
    if (mode === 'host' && hexVal(esc[1]) < 8 && esc !== '%25') fail(`invalid URL escape ${quote(esc)}`);
    if (mode === 'zone' && esc !== '%25' && v !== 0x20 && !hostByteOk(v)) fail(`invalid URL escape ${quote(esc)}`);
    bytes.push(v);
    i += 2;
  }
  return { text: bytesText(bytes), bytes };
}

// Go's escape(path, encodePath): the default escaping a RawPath is compared against.
function escapePath(bytes) {
  const ok = new Set('$&+,/:;=@-_.~');
  let out = '';
  for (const b of bytes) {
    const c = String.fromCharCode(b);
    out += b < 0x80 && (/[A-Za-z0-9]/.test(c) || ok.has(c)) ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

const validOptionalPort = (p) => p === '' || (p[0] === ':' && /^[0-9]*$/.test(p.slice(1)));
const portFail = (colonPort) => fail(`invalid port ${quote(colonPort)} after host`);

// Go's parseHost: the host text (brackets and port kept) or a failure.
function parseHost(scheme, host) {
  const open = host.lastIndexOf('[');
  if (open > 0) fail('invalid IP-literal');
  if (open === 0) {
    const close = host.lastIndexOf(']');
    if (close < 0) fail("missing ']' in host");
    const colonPort = host.slice(close + 1);
    if (!validOptionalPort(colonPort)) portFail(colonPort);
    const inner = host.slice(1, close);
    const zoneAt = inner.indexOf('%25');
    const name = zoneAt >= 0
      ? unescape(inner.slice(0, zoneAt), 'host').text + unescape(inner.slice(zoneAt), 'zone').text
      : unescape(inner, 'host').text;
    const addr = parseAddr(name);
    if (typeof addr === 'string') fail(`invalid host: ${addr}`);
    if (addr.is4) fail('invalid IP-literal');
    return `[${name}]${colonPort}`;
  }
  const first = host.indexOf(':');
  if (first !== -1) {
    const at = scheme === 'postgres' || scheme === 'postgresql' ? host.lastIndexOf(':') : first;
    if (!validOptionalPort(host.slice(at))) portFail(host.slice(at));
  }
  return unescape(host, 'host').text;
}

const USERINFO_OK = new Set("-._:~!$&'()*+,;=%@");
// Go's parseAuthority: the host text, the userinfo validated and dropped. The host is read first, as Go does.
function parseAuthority(scheme, authority) {
  const at = authority.lastIndexOf('@');
  const host = parseHost(scheme, at < 0 ? authority : authority.slice(at + 1));
  if (at < 0) return host;
  const userinfo = authority.slice(0, at);
  for (const c of userinfo) {
    if (!/[A-Za-z0-9]/.test(c) && !USERINFO_OK.has(c)) fail('net/url: invalid userinfo');
  }
  const colon = userinfo.indexOf(':');
  if (colon < 0) unescape(userinfo, 'user');
  else {
    unescape(userinfo.slice(0, colon), 'user');
    unescape(userinfo.slice(colon + 1), 'user');
  }
  return host;
}

// Go's getScheme: [scheme, rest], the scheme '' when there is none.
function getScheme(raw) {
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (/[A-Za-z]/.test(c)) continue;
    if (/[0-9+.-]/.test(c)) {
      if (i === 0) return ['', raw];
      continue;
    }
    if (c === ':') {
      if (i === 0) fail('missing protocol scheme');
      return [raw.slice(0, i).toLowerCase(), raw.slice(i + 1)];
    }
    return ['', raw];
  }
  return ['', raw];
}

// url.Parse(raw) projected to OPA's fields; throws ParseFailure.
function parseURL(raw) {
  const hash = raw.indexOf('#');
  const beforeFrag = hash < 0 ? raw : raw.slice(0, hash);
  const frag = hash < 0 ? '' : raw.slice(hash + 1);
  const fields = {};
  try {
    parseMain(beforeFrag, fields);
  } catch (e) {
    if (e instanceof ParseFailure) e.beforeFrag = beforeFrag;
    throw e;
  }
  if (frag !== '') {
    try {
      fields.fragment = unescape(frag, 'fragment').text;
    } catch (e) {
      if (e instanceof ParseFailure) e.fragment = true;
      throw e;
    }
  }
  return fields;
}

// Go's query split: a lone trailing '?' is ForceQuery and reports nothing; any other '?' starts raw_query.
function splitQuery(rest, fields) {
  if (rest.endsWith('?') && rest.indexOf('?') === rest.length - 1) return rest.slice(0, -1);
  const q = rest.indexOf('?');
  if (q < 0) return rest;
  if (q + 1 < rest.length) fields.raw_query = rest.slice(q + 1);
  return rest.slice(0, q);
}

// The authority of a '//' rest: hostname and port into fields, the path rest back.
function applyAuthority(scheme, rest, fields) {
  const authority = rest.slice(2);
  const slash = authority.indexOf('/');
  const host = parseAuthority(scheme, slash < 0 ? authority : authority.slice(0, slash));
  const colon = host.lastIndexOf(':');
  let hostname = host;
  if (colon !== -1 && validOptionalPort(host.slice(colon))) {
    hostname = host.slice(0, colon);
    if (colon + 1 < host.length) fields.port = host.slice(colon + 1);
  }
  if (hostname.startsWith('[') && hostname.endsWith(']')) hostname = hostname.slice(1, -1);
  if (hostname !== '') fields.hostname = hostname;
  return slash < 0 ? '' : authority.slice(slash);
}

function parseMain(raw, fields) {
  for (const c of raw) {
    const cp = c.codePointAt(0);
    if (cp < 0x20 || cp === 0x7f) fail('net/url: invalid control character in URL');
  }
  if (raw === '*') {
    fields.path = '*';
    fields.raw_path = '*';
    return;
  }
  const [scheme, afterScheme] = getScheme(raw);
  if (scheme !== '') fields.scheme = scheme;
  let rest = splitQuery(afterScheme, fields);
  if (!rest.startsWith('/')) {
    if (scheme !== '') return; // opaque: validated no further, and not reported
    const segment = rest.split('/')[0];
    if (segment.includes(':')) fail('first path segment in URL cannot contain colon');
  }
  if ((scheme !== '' || !rest.startsWith('///')) && rest.startsWith('//')) {
    rest = applyAuthority(scheme, rest, fields);
  }
  if (rest !== '') {
    const { text, bytes } = unescape(rest, 'path');
    fields.path = text;
    fields.raw_path = escapePath(bytes) === rest ? text : rest;
  }
}

function uriParse([arg]) {
  const raw = operandOf('uri.parse', 1, arg, 'string');
  let fields;
  try {
    fields = parseURL(raw);
  } catch (e) {
    if (e instanceof ParseFailure) {
      throw builtinError('uri.parse', `parse ${quote(e.fragment ? raw : e.beforeFrag ?? raw)}: ${e.message}`);
    }
    throw e;
  }
  const order = ['scheme', 'hostname', 'port', 'path', 'raw_path', 'raw_query', 'fragment'];
  return objectOf(order.filter((k) => fields[k] !== undefined && fields[k] !== '').map((k) => [k, fields[k]]));
}

function uriIsValid([arg]) {
  const raw = operandOf('uri.is_valid', 1, arg, 'string');
  if (raw === '') return false;
  try {
    parseURL(raw);
    return true;
  } catch (e) {
    if (e instanceof ParseFailure) return false;
    throw e;
  }
}

defineBuiltin('uri.parse', { fn: uriParse });
defineBuiltin('uri.is_valid', { fn: uriIsValid });
