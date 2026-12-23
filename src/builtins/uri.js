// L072-uri: uri.parse, uri.is_valid (Go's net/url.Parse).
// Follows OPA v1.23.0's v1/topdown/uri.go:
// - uri.parse(s) returns an object containing non-empty scheme, hostname, port,
//   path, raw_path (set whenever path is present, defaulting to path),
//   raw_query, and fragment.
// - uri.is_valid(x) returns false for non-strings, empty string, or any string
//   rejected by Go's net/url.Parse.
// - Matches Go's exact error messages for invalid escapes, userinfo, and ports.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { objectOf } from '../core/value.js';

const isAlpha = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const isAsciiDigit = (c) => c >= '0' && c <= '9';
const isHex = (c) => isAsciiDigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
const unhex = (c) => parseInt(c, 16);

function hasControlByte(s) {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function parseError(raw, msg) {
  return `parse ${quote(raw)}: ${msg}`;
}

function getScheme(s) {
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (isAlpha(c)) continue;
    if (isAsciiDigit(c) || c === '+' || c === '-' || c === '.') {
      if (i === 0) return { scheme: '', rest: s, err: null };
    } else if (c === ':') {
      if (i === 0) return { scheme: '', rest: s, err: 'missing protocol scheme' };
      return { scheme: s.slice(0, i), rest: s.slice(i + 1), err: null };
    } else {
      return { scheme: '', rest: s, err: null };
    }
  }
  return { scheme: '', rest: s, err: null };
}

function validUserinfo(s) {
  const allowed = "-._:~!$&'()*+,;=%@";
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (!isAlpha(c) && !isAsciiDigit(c) && !allowed.includes(c)) return false;
  }
  return true;
}

function unescapeGo(s, mode) {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === '%') {
      if (i + 2 >= s.length || !isHex(s[i + 1]) || !isHex(s[i + 2])) {
        const bad = s.slice(i, Math.min(i + 3, s.length));
        return { value: '', err: `invalid URL escape ${quote(bad)}` };
      }
      const byte = (unhex(s[i + 1]) << 4) | unhex(s[i + 2]);
      if (mode === 'host' && byte < 0x80) {
        const ch = String.fromCharCode(byte);
        if (!isHostEscapedAllowed(ch)) {
          return { value: '', err: `invalid URL escape ${quote(s.slice(i, i + 3))}` };
        }
      }
      out += String.fromCharCode(byte);
      i += 2;
    } else {
      out += c;
    }
  }
  return { value: out, err: null };
}

function isHostEscapedAllowed(c) {
  const special = "!$&'()*+,;=:[]<>\"";
  return special.includes(c);
}

function decodeUTF8Bytes(latin1) {
  const bytes = new Uint8Array(latin1.length);
  for (let i = 0; i < latin1.length; i += 1) bytes[i] = latin1.charCodeAt(i);
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f));
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const cp = ((b0 & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
      out += String.fromCodePoint(cp);
      i += 4;
    } else {
      out += '\ufffd';
      i += 1;
    }
  }
  return out;
}

function validOptionalPort(port) {
  if (port === '') return true;
  if (port[0] !== ':') return false;
  for (let i = 1; i < port.length; i += 1) {
    if (!isAsciiDigit(port[i])) return false;
  }
  return true;
}

function parseHost(host) {
  if (host.startsWith('[')) {
    const close = host.indexOf(']');
    if (close < 0) return { err: "missing ']' in host" };
    const after = host.slice(close + 1);
    if (!validOptionalPort(after)) return { err: `invalid port ${quote(after)} after host` };
    const inner = host.slice(1, close);
    const unesc = unescapeGo(inner, 'host');
    if (unesc.err !== null) return { err: unesc.err };
    return { host: `[${unesc.value}]${after}`, err: null };
  }
  const colon = host.lastIndexOf(':');
  if (colon >= 0) {
    const port = host.slice(colon);
    if (!validOptionalPort(port)) return { err: `invalid port ${quote(port)} after host` };
  }
  const unesc = unescapeGo(host, 'host');
  if (unesc.err !== null) return { err: unesc.err };
  return { host: unesc.value, err: null };
}

function parseAuthority(authority) {
  const at = authority.lastIndexOf('@');
  if (at < 0) return parseHost(authority);
  const userinfo = authority.slice(0, at);
  const hostport = authority.slice(at + 1);
  if (!validUserinfo(userinfo)) return { err: 'net/url: invalid userinfo' };
  return parseHost(hostport);
}

function splitHostnamePort(hostport) {
  const colon = hostport.lastIndexOf(':');
  if (colon < 0) return { hostname: hostport, port: '' };
  if (hostport.startsWith('[')) {
    const close = hostport.indexOf(']');
    if (colon > close) return { hostname: hostport.slice(1, close), port: hostport.slice(colon + 1) };
    return { hostname: hostport.slice(1, close), port: '' };
  }
  return { hostname: hostport.slice(0, colon), port: hostport.slice(colon + 1) };
}

function shouldEscapePath(ch) {
  const unescaped = "-._~/$&+=:@,;";
  return !isAlpha(ch) && !isAsciiDigit(ch) && !unescaped.includes(ch);
}

function escapePathGo(path) {
  let out = '';
  for (let i = 0; i < path.length; i += 1) {
    const ch = path[i];
    if (shouldEscapePath(ch)) {
      const code = path.charCodeAt(i);
      const hex = '0123456789ABCDEF';
      out += `%${hex[(code >> 4) & 0xf]}${hex[code & 0xf]}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function parseURL(raw) {
  if (hasControlByte(raw)) {
    return { err: parseError(raw, 'net/url: invalid control character in URL') };
  }
  if (raw === '') return { scheme: '', hostname: '', port: '', path: '', rawPath: '', rawQuery: '', fragment: '', err: null };
  if (raw === '*') return { scheme: '', hostname: '', port: '', path: '*', rawPath: '*', rawQuery: '', fragment: '', err: null };

  let rest = raw;
  let fragment = '';
  const hash = rest.indexOf('#');
  if (hash >= 0) {
    const fragRaw = rest.slice(hash + 1);
    const unesc = unescapeGo(fragRaw, 'fragment');
    if (unesc.err !== null) return { err: parseError(raw, unesc.err) };
    fragment = decodeUTF8Bytes(unesc.value);
    rest = rest.slice(0, hash);
  }

  const sc = getScheme(rest);
  if (sc.err !== null) return { err: parseError(raw, sc.err) };
  const scheme = sc.scheme.toLowerCase();
  rest = sc.rest;

  let rawQuery = '';
  const q = rest.indexOf('?');
  if (q >= 0) {
    rawQuery = rest.slice(q + 1);
    rest = rest.slice(0, q);
  }

  let hostname = '';
  let port = '';
  let rawPath = '';
  let path = '';

  if (scheme !== '' && !rest.startsWith('/')) {
    // Opaque URI (e.g. mailto:user@example.com)
    return { scheme, hostname: '', port: '', path: '', rawPath: '', rawQuery, fragment, err: null };
  }

  if (rest.startsWith('//')) {
    const afterSlashes = rest.slice(2);
    const slash = afterSlashes.indexOf('/');
    const authority = slash >= 0 ? afterSlashes.slice(0, slash) : afterSlashes;
    rawPath = slash >= 0 ? afterSlashes.slice(slash) : '';
    const parsedHost = parseAuthority(authority);
    if (parsedHost.err !== null) return { err: parseError(raw, parsedHost.err) };
    const hp = splitHostnamePort(parsedHost.host);
    hostname = hp.hostname;
    port = hp.port;
  } else {
    rawPath = rest;
  }

  if (rawPath !== '') {
    const unesc = unescapeGo(rawPath, 'path');
    if (unesc.err !== null) return { err: parseError(raw, unesc.err) };
    path = decodeUTF8Bytes(unesc.value);
    const reEscaped = escapePathGo(unesc.value);
    if (reEscaped === rawPath) rawPath = path;
  }

  return { scheme, hostname, port, path, rawPath, rawQuery, fragment, err: null };
}

function uriParse([value]) {
  operandOf('uri.parse', 1, value, 'string');
  const parsed = parseURL(value);
  if (parsed.err !== null) throw builtinError('uri.parse', parsed.err);
  const pairs = [];
  if (parsed.scheme !== '') pairs.push(['scheme', parsed.scheme]);
  if (parsed.hostname !== '') pairs.push(['hostname', parsed.hostname]);
  if (parsed.port !== '') pairs.push(['port', parsed.port]);
  if (parsed.path !== '') {
    pairs.push(['path', parsed.path]);
    pairs.push(['raw_path', parsed.rawPath || parsed.path]);
  }
  if (parsed.rawQuery !== '') pairs.push(['raw_query', parsed.rawQuery]);
  if (parsed.fragment !== '') pairs.push(['fragment', parsed.fragment]);
  return objectOf(pairs);
}

function uriIsValid([value]) {
  if (typeof value !== 'string' || value.length === 0) return false;
  return parseURL(value).err === null;
}

defineBuiltin('uri.parse', { fn: uriParse });
defineBuiltin('uri.is_valid', { fn: uriIsValid });
