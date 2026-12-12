// Go's net/url Parse, for uri.parse and uri.is_valid (DESIGN.md "Leaves", L072-uri): the scheme, authority,
// path, query and fragment split as Go splits them, with Go's error messages letter for letter
// (`parse "<url>": invalid port ":x" after host`). The answer is the fields OPA reports, each present only
// when non-empty: scheme (lowercased), hostname, port, path, raw_path, raw_query, fragment. raw_path is
// the path re-escaped segment by segment, so an escape Go need not have made (%21) reads back plain while
// one that carries meaning (%2F) stands.

const HEX = '0123456789ABCDEF';
const isAlpha = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
const isDigit = (c) => c >= 0x30 && c <= 0x39;
const hexValue = (c) => (isDigit(c) ? c - 0x30
  : c >= 0x61 && c <= 0x66 ? c - 0x61 + 10
    : c >= 0x41 && c <= 0x46 ? c - 0x41 + 10 : -1);

/** The text as UTF-8 bytes; a lone surrogate encodes as U+FFFD, as a Go string holds no other reading of it. */
function utf8Bytes(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.codePointAt(i);
    if (cp > 0xffff) i++;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

/** The string of UTF-8 bytes, an invalid sequence reading as U+FFFD, as Go's JSON encoding of it does. */
function utf8String(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const len = b < 0x80 ? 1 : b < 0xc2 ? 0 : b < 0xe0 ? 2 : b < 0xf0 ? 3 : b < 0xf5 ? 4 : 0;
    let cp = len === 1 ? b : b & (0x7f >> len);
    let ok = len !== 0 && i + len <= bytes.length;
    for (let k = 1; ok && k < len; k++) {
      if ((bytes[i + k] & 0xc0) !== 0x80) ok = false;
      else cp = (cp << 6) | (bytes[i + k] & 0x3f);
    }
    if (ok && len > 1 && (cp < [0, 0, 0x80, 0x800, 0x10000][len] || cp > 0x10ffff
      || (cp >= 0xd800 && cp <= 0xdfff))) ok = false;
    out += String.fromCodePoint(ok ? cp : 0xfffd);
    i += ok ? len : 1;
  }
  return out;
}

/** Go's strconv.Quote, for the URL in a parse error and the tail of an escape error. */
function goQuote(text) {
  let out = '"';
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (c >= 0x20 && c !== 0x7f) out += ch;
    else if (c < 0x100) out += `\\x${HEX[c >> 4]}${HEX[c & 0x0f]}`;
    else out += ch;
  }
  return `${out}"`;
}

class ParseError extends Error {}

/**
 * Go's unescape of `text` in one of its modes ('path', 'host', 'fragment'): percent escapes decoded, a bad
 * one Go's invalid URL escape. In a host, an escape of an ASCII byte other than %25 is that same error.
 */
function unescape(text, mode) {
  const bytes = utf8Bytes(text);
  const out = [];
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (c !== 0x25) { out.push(c); continue; } // not %
    const hi = i + 1 < bytes.length ? hexValue(bytes[i + 1]) : -1;
    const lo = i + 2 < bytes.length ? hexValue(bytes[i + 2]) : -1;
    const tail = () => goQuote(utf8String(bytes.slice(i, i + 3)));
    if (hi < 0 || lo < 0) throw new ParseError(`invalid URL escape ${tail()}`);
    const byte = (hi << 4) | lo;
    if (mode === 'host' && byte < 0x80 && byte !== 0x25) {
      throw new ParseError(`invalid URL escape ${tail()}`);
    }
    out.push(byte);
    i += 2;
  }
  return utf8String(out);
}

/** Whether a path segment byte stands unescaped, Go's encodePathSegment. */
function segmentStands(c) {
  if (isAlpha(c) || isDigit(c)) return true;
  return '-_.~!$&\'()*+:=@'.includes(String.fromCodePoint(c));
}

/** The raw_path of a raw path text: each segment unescaped, then escaped as a segment. */
function rawPathOf(raw) {
  return raw.split('/').map((segment) => {
    let out = '';
    for (const c of utf8Bytes(unescape(segment, 'path'))) {
      out += segmentStands(c) ? String.fromCodePoint(c) : `%${HEX[c >> 4]}${HEX[c & 0x0f]}`;
    }
    return out;
  }).join('/');
}

/** Go's getScheme: the scheme and the rest, or no scheme. */
function getScheme(raw) {
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (isAlpha(c)) continue;
    if (isDigit(c) || c === 0x2b || c === 0x2d || c === 0x2e) { // + - .
      if (i === 0) return ['', raw];
      continue;
    }
    if (c === 0x3a) { // :
      if (i === 0) return ['', raw];
      return [raw.slice(0, i).toLowerCase(), raw.slice(i + 1)];
    }
    return ['', raw];
  }
  return ['', raw];
}

/** Go's validOptionalPort: empty, or a colon and ASCII digits only. */
function validOptionalPort(port) {
  if (port === '') return true;
  if (!port.startsWith(':')) return false;
  for (const ch of port.slice(1)) {
    if (!isDigit(ch.charCodeAt(0))) return false;
  }
  return true;
}

/** Go's validUserinfo: the characters a userinfo may hold, escapes well-formed. */
function validUserinfo(userinfo) {
  for (let i = 0; i < userinfo.length; i++) {
    const c = userinfo.charCodeAt(i);
    if (isAlpha(c) || isDigit(c) || '-._~!$&\'()*+,;=:%'.includes(userinfo[i])) {
      if (userinfo[i] === '%'
        && (hexValue(userinfo.charCodeAt(i + 1)) < 0 || hexValue(userinfo.charCodeAt(i + 2)) < 0)) {
        return false;
      }
      continue;
    }
    return false;
  }
  return true;
}

/** Whether a host character stands, Go's host validation: reg-name characters and ']' as Go leaves it. */
function validHostChar(ch) {
  const c = ch.codePointAt(0);
  if (c >= 0x80) return true;
  return isAlpha(c) || isDigit(c) || '-._~!$&\'()*+,;=%]'.includes(ch);
}

/**
 * Go's parseHost: the hostname and port of an authority's host part, Go's errors for a bad port, a missing
 * ']', a bad escape, a character a host may not hold.
 */
function parseHost(host) {
  let port = '';
  if (host.startsWith('[')) {
    const close = host.lastIndexOf(']');
    if (close < 0) throw new ParseError("missing ']' in host");
    const colonPort = host.slice(close + 1);
    if (!validOptionalPort(colonPort)) {
      throw new ParseError(`invalid port ${goQuote(colonPort)} after host`);
    }
    port = colonPort.slice(1);
    const inside = host.slice(1, close);
    const zone = inside.indexOf('%25');
    const hostname = zone < 0 ? inside
      : `${unescape(inside.slice(0, zone), 'host')}%${unescape(inside.slice(zone + 3), 'host')}`;
    return [hostname, port];
  }
  const colon = host.lastIndexOf(':');
  if (colon >= 0) {
    const colonPort = host.slice(colon);
    if (!validOptionalPort(colonPort)) {
      throw new ParseError(`invalid port ${goQuote(colonPort)} after host`);
    }
    port = colonPort.slice(1);
    host = host.slice(0, colon);
  }
  for (const ch of host) {
    if (!validHostChar(ch)) throw new ParseError(`invalid character ${goQuote(ch)} in host name`);
  }
  return [unescape(host, 'host'), port];
}

/** Go's parseAuthority: userinfo validated and dropped, the host parsed. */
function parseAuthority(authority) {
  const at = authority.lastIndexOf('@');
  if (at < 0) return parseHost(authority);
  if (!validUserinfo(authority.slice(0, at))) throw new ParseError('net/url: invalid userinfo');
  return parseHost(authority.slice(at + 1));
}

/**
 * Go's url.Parse of `raw`, as the fields OPA's uri.parse reports: an object of the non-empty scheme,
 * hostname, port, path, raw_path, raw_query and fragment. A bad URL throws ParseError with Go's whole
 * message, `parse "<url>": ...`.
 */
export function parseURI(raw) {
  try {
    return parse(raw);
  } catch (err) {
    if (err instanceof ParseError) throw new ParseError(`parse ${goQuote(raw)}: ${err.message}`);
    throw err;
  }
}

function parse(raw) {
  for (const ch of raw) {
    const c = ch.codePointAt(0);
    if (c < 0x20 || c === 0x7f) throw new ParseError('net/url: invalid control character in URL');
  }
  const fields = {};
  let rest = raw;
  const hash = rest.indexOf('#');
  if (hash >= 0) {
    const fragment = unescape(rest.slice(hash + 1), 'fragment');
    if (fragment !== '') fields.fragment = fragment;
    rest = rest.slice(0, hash);
  }
  const [scheme, afterScheme] = getScheme(rest);
  if (scheme !== '') fields.scheme = scheme;
  rest = afterScheme;
  const question = rest.indexOf('?');
  if (question >= 0) {
    const query = rest.slice(question + 1);
    if (query !== '') fields.raw_query = query;
    rest = rest.slice(0, question);
  }
  if (!rest.startsWith('/')) {
    if (scheme !== '') return fields; // opaque: mailto:user@example.com and kin
    const segment = rest.split('/')[0];
    if (segment.includes(':')) {
      throw new ParseError(`first path segment in URL cannot contain colon ${goQuote(segment)}`);
    }
  }
  if (rest.startsWith('//')) {
    const slash = rest.indexOf('/', 2);
    const authority = slash < 0 ? rest.slice(2) : rest.slice(2, slash);
    const [hostname, port] = parseAuthority(authority);
    if (hostname !== '') fields.hostname = hostname;
    if (port !== '') fields.port = port;
    rest = slash < 0 ? '' : rest.slice(slash);
  }
  if (rest !== '') {
    fields.path = unescape(rest, 'path');
    fields.raw_path = rawPathOf(rest);
  }
  return fields;
}
