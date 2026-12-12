// Go's net/url Parse, as far as uri.parse and uri.is_valid report it: scheme, hostname, port, path, the
// escaped path, raw query and fragment, with Go's error messages.

import { quote } from '../../core/text.js';

export class BadURL extends Error {}

const HEX = '0123456789ABCDEF';

function bytesOf(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return bytes;
}

function stringOf(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const len = b < 0x80 ? 1 : b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
    const slice = bytes.slice(i, i + len);
    let cp = null;
    if (len > 0 && slice.length === len && slice.slice(1).every((c) => c >= 0x80 && c <= 0xbf)) {
      cp = len === 1 ? slice[0] : slice[0] & (0x7f >> len);
      for (let j = 1; j < len; j++) cp = (cp << 6) | (slice[j] & 63);
      const floor = [0, 0, 0x80, 0x800, 0x10000][len];
      if (cp < floor || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) cp = null;
    }
    if (cp === null) {
      out += '\ufffd';
      i++;
    } else {
      out += String.fromCodePoint(cp);
      i += len;
    }
  }
  return out;
}

// Go's unescape. In a host, a percent escape of an ASCII byte is refused; in a zone, only %25 stands.
function unescape(raw, s, mode) {
  const bytes = [];
  const chars = [...s];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] !== '%') {
      bytes.push(...bytesOf(chars[i]));
      continue;
    }
    const pair = chars.slice(i + 1, i + 3).join('');
    if (!/^[0-9A-Fa-f]{2}$/.test(pair)) throw new BadURL(`parse ${quote(raw)}: invalid URL escape "%${pair}"`);
    const byte = parseInt(pair, 16);
    if (mode === 'host' && byte < 0x80) throw new BadURL(`parse ${quote(raw)}: invalid URL escape "%${pair}"`);
    if (mode === 'zone' && byte !== 0x25) throw new BadURL(`parse ${quote(raw)}: invalid URL escape "%${pair}"`);
    bytes.push(byte);
    i += 2;
  }
  return stringOf(bytes);
}

function shouldEscapePath(byte) {
  const ch = String.fromCharCode(byte);
  if (/[A-Za-z0-9\-_.~!$&'()*+,;=:@/]/.test(ch)) return false;
  return true;
}

// The escaped path: Go's EscapedPath, where an escape of a byte that needs none is written as the byte.
function escapedPath(rawPath) {
  let out = '';
  const chars = [...rawPath];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(chars.slice(i + 1, i + 3).join(''))) {
      const byte = parseInt(chars.slice(i + 1, i + 3).join(''), 16);
      const literal = byte < 0x80 && !shouldEscapePath(byte) && !'/;,?%'.includes(String.fromCharCode(byte));
      if (literal) out += String.fromCharCode(byte);
      else out += chars.slice(i, i + 3).join('');
      i += 2;
      continue;
    }
    for (const byte of bytesOf(chars[i])) {
      out += shouldEscapePath(byte) ? `%${HEX[byte >> 4]}${HEX[byte & 15]}` : String.fromCharCode(byte);
    }
  }
  return out;
}

function validOptionalPort(s) {
  return s === '' || /^:[0-9]*$/.test(s);
}

function checkHostChars(raw, host) {
  for (const byte of bytesOf(host)) {
    if (byte >= 0x80) continue;
    const ch = String.fromCharCode(byte);
    if (!/[A-Za-z0-9\-._~!$&'()*+,;=:[\]%]/.test(ch)) {
      throw new BadURL(`parse ${quote(raw)}: invalid character ${quote(ch)} in host name`);
    }
  }
}

function parseBracketHost(raw, host) {
  const close = host.indexOf(']');
  if (close < 0) throw new BadURL(`parse ${quote(raw)}: missing ']' in host`);
  const inner = host.slice(1, close);
  const after = host.slice(close + 1);
  if (!validOptionalPort(after)) {
    if (after.startsWith(':')) throw new BadURL(`parse ${quote(raw)}: invalid port ${quote(after)} after host`);
    throw new BadURL(`parse ${quote(raw)}: invalid character ${quote(after[0])} after host`);
  }
  checkHostChars(raw, inner);
  let hostname = inner;
  const zoneAt = inner.indexOf('%');
  if (zoneAt >= 0) {
    if (!inner.startsWith('%25', zoneAt)) {
      const pair = inner.slice(zoneAt + 1, zoneAt + 3);
      throw new BadURL(`parse ${quote(raw)}: invalid URL escape "%${pair}"`);
    }
    hostname = `${inner.slice(0, zoneAt)}%${unescape(raw, inner.slice(zoneAt + 3), 'zone')}`;
  }
  return { hostname, port: after.startsWith(':') ? after.slice(1) : '' };
}

function parseHost(raw, host) {
  if (host.startsWith('[')) return parseBracketHost(raw, host);
  let name = host;
  let port = '';
  const colon = host.lastIndexOf(':');
  if (colon >= 0) {
    const colonPort = host.slice(colon);
    if (!validOptionalPort(colonPort)) {
      throw new BadURL(`parse ${quote(raw)}: invalid port ${quote(colonPort)} after host`);
    }
    name = host.slice(0, colon);
    port = colonPort.slice(1);
  }
  checkHostChars(raw, name);
  return { hostname: unescape(raw, name, 'host'), port };
}

function parseAuthority(raw, authority) {
  let host = authority;
  const at = authority.lastIndexOf('@');
  if (at >= 0) {
    const userinfo = authority.slice(0, at);
    host = authority.slice(at + 1);
    for (const ch of userinfo) {
      if (!/[A-Za-z0-9\-._~%!$&'()*+,;=:]/.test(ch)) {
        throw new BadURL(`parse ${quote(raw)}: net/url: invalid userinfo`);
      }
    }
    unescape(raw, userinfo, 'user');
  }
  return parseHost(raw, host);
}

function getScheme(s) {
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (/[A-Za-z]/.test(ch)) continue;
    if (/[0-9+\-.]/.test(ch) && i > 0) continue;
    if (ch === ':' && i > 0) return { scheme: s.slice(0, i).toLowerCase(), rest: s.slice(i + 1) };
    return { scheme: '', rest: s };
  }
  return { scheme: '', rest: s };
}

/** The parts of `raw` as Go's url.Parse reads them; throws BadURL with Go's message. */
export function parseURL(raw) {
  for (const ch of raw) {
    if (ch < ' ' || ch === '\x7f') {
      throw new BadURL(`parse ${quote(raw)}: net/url: invalid control character in URL`);
    }
  }
  const out = { scheme: '', hostname: '', port: '', path: '', rawPath: '', rawQuery: '', fragment: '' };
  let rest = raw;
  let rawFragment = null;
  const hash = rest.indexOf('#');
  if (hash >= 0) {
    rawFragment = rest.slice(hash + 1);
    rest = rest.slice(0, hash);
  }
  const split = getScheme(rest);
  out.scheme = split.scheme;
  rest = split.rest;
  const question = rest.indexOf('?');
  if (question >= 0) {
    out.rawQuery = rest.slice(question + 1);
    rest = rest.slice(0, question);
  }
  if (!rest.startsWith('/')) {
    if (out.scheme !== '') {
      if (rawFragment !== null) out.fragment = unescape(raw, rawFragment, 'fragment');
      return out;
    }
    const segment = rest.split('/')[0];
    if (segment.includes(':')) {
      throw new BadURL(`parse ${quote(raw)}: first path segment in URL cannot contain colon ${quote(segment)}`);
    }
  }
  if (rest.startsWith('//')) {
    const after = rest.slice(2);
    const slash = after.indexOf('/');
    const authority = slash < 0 ? after : after.slice(0, slash);
    rest = slash < 0 ? '' : after.slice(slash);
    const host = parseAuthority(raw, authority);
    out.hostname = host.hostname;
    out.port = host.port;
  }
  if (rest !== '') {
    out.path = unescape(raw, rest, 'path');
    out.rawPath = escapedPath(rest);
  }
  if (rawFragment !== null) out.fragment = unescape(raw, rawFragment, 'fragment');
  return out;
}
