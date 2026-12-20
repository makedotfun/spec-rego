// Byte-level helpers for L072-uri: Go strings are byte strings, so a percent-decoded component is kept as
// bytes until it is handed back, when invalid UTF-8 reads as U+FFFD (as Go's JSON encoding of it would).
// The allowed-punctuation sets are Go net/url's escaping modes, as inferred from its documented behaviour:
// path escapes the sub-delims ! ' ( ) *, fragment keeps them but still escapes ', host and zone keep the
// sub-delims plus : [ ] < > ", and userinfo keeps : but escapes @ / ?.

const ALLOWED = {
  path: "-._~$&+,/:;=@",
  fragment: "-._~$&+,/:;=@?!()*",
  host: "-._~!$&'()*+,;=:<>\"][]",
  zone: "-._~!$&'()*+,;=:<>\"][]",
  user: '-._~$&+,;=:',
};
const HEX = '0123456789ABCDEF';

/** The UTF-8 bytes of a well-formed string. */
export function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

/** Bytes read as UTF-8, one U+FFFD per byte that cannot start or continue a valid sequence. */
export function bytesToString(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    const len = b < 0x80 ? 1 : b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
    let cp = len === 1 ? b : len === 0 ? -1 : b & (0x7f >> len);
    for (let j = 1; cp >= 0 && j < len; j += 1) {
      const c = bytes[i + j];
      if (c === undefined || c < 0x80 || c > 0xbf) cp = -1;
      else cp = (cp << 6) | (c & 0x3f);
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

function shouldEscape(byte, mode) {
  if ((byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a)) return false;
  return byte >= 0x80 || !ALLOWED[mode].includes(String.fromCharCode(byte));
}

/** Go's escape of `bytes` in `mode`: percent-encoding, uppercase hex. */
export function escapeBytes(bytes, mode) {
  let out = '';
  for (const byte of bytes) {
    out += shouldEscape(byte, mode) ? `%${HEX[byte >> 4]}${HEX[byte & 15]}` : String.fromCharCode(byte);
  }
  return out;
}

const isHex = (ch) => ch !== undefined && '0123456789abcdefABCDEF'.includes(ch);
const hexValue = (ch) => '0123456789abcdef'.indexOf(ch.toLowerCase());

/**
 * Go's unescape of `s` in `mode`, as bytes. Throws an Error carrying Go's message: an invalid escape, an
 * ASCII escape in a host (only %25 of an ASCII byte is allowed there), a zone escape of a byte that could
 * not be written literally (a space excepted), or a literal host character that must be escaped.
 */
export function unescapeToBytes(s, mode) {
  const bytes = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '%') {
      const esc = s.slice(i, i + 3);
      if (!isHex(s[i + 1]) || !isHex(s[i + 2])) throw new Error(`invalid URL escape ${goQuote(esc)}`);
      const byte = hexValue(s[i + 1]) * 16 + hexValue(s[i + 2]);
      if (mode === 'host' && hexValue(s[i + 1]) < 8 && esc !== '%25') {
        throw new Error(`invalid URL escape ${goQuote(esc)}`);
      }
      if (mode === 'zone' && esc !== '%25' && byte !== 0x20 && shouldEscape(byte, 'host')) {
        throw new Error(`invalid URL escape ${goQuote(esc)}`);
      }
      bytes.push(byte);
      i += 3;
    } else {
      const cp = s.codePointAt(i);
      const text = String.fromCodePoint(cp);
      if ((mode === 'host' || mode === 'zone') && cp < 0x80 && shouldEscape(cp, mode)) {
        throw new Error(`invalid character ${goQuote(text)} in host name`);
      }
      bytes.push(...utf8Bytes(text));
      i += text.length;
    }
  }
  return bytes;
}

const SIMPLE_ESCAPES = { '\u0007': '\\a', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\u000b': '\\v', '\\': '\\\\', '"': '\\"' };

function quotedCodePoint(cp) {
  const text = String.fromCodePoint(cp);
  if (SIMPLE_ESCAPES[text]) return SIMPLE_ESCAPES[text];
  const printable = cp >= 0x20 && cp !== 0x7f && !(cp >= 0x80 && cp <= 0xa0)
    && cp !== 0x2028 && cp !== 0x2029 && cp !== 0xfeff;
  if (printable) return text;
  if (cp < 0x80) return `\\x${HEX[cp >> 4]}${HEX[cp & 15]}`.toLowerCase();
  if (cp <= 0xffff) return `\\u${cp.toString(16).padStart(4, '0')}`;
  return `\\U${cp.toString(16).padStart(8, '0')}`;
}

/** Go's %q quoting of a string (strconv.Quote), approximated for non-printable code points. */
export function goQuote(s) {
  let out = '"';
  for (const ch of s) out += quotedCodePoint(ch.codePointAt(0));
  return `${out}"`;
}
