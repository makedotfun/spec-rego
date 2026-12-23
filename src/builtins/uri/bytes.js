// L072-uri helper: Go strings as byte strings. A Go string is bytes, and percent-decoding can make bytes that are
// not valid UTF-8, so the parser works on a JS string whose code units are the bytes (0-255) and only decodes to
// a Rego string at the end, an invalid byte becoming U+FFFD as Go's JSON encoding of such a string writes it.
// Escaping, slicing and error quoting then follow Go byte for byte.

import { quote } from '../../core/text.js';

/** A Go parse failure: its message is the inner error's text, without the `parse "...":` wrapper. */
export class ParseFailure extends Error {}

/** The UTF-8 bytes of `s` as a byte string. */
export function bytesOf(s) {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out += ch;
    else if (cp < 0x800) out += String.fromCharCode(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) {
      out += String.fromCharCode(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out += String.fromCharCode(
        0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return out;
}

// The second byte's range for a multi-byte lead, Go's utf8 acceptance table: overlong forms, surrogates and
// values past U+10FFFF are not valid encodings.
function secondRange(lead) {
  if (lead === 0xe0) return [0xa0, 0xbf];
  if (lead === 0xed) return [0x80, 0x9f];
  if (lead === 0xf0) return [0x90, 0xbf];
  if (lead === 0xf4) return [0x80, 0x8f];
  return [0x80, 0xbf];
}

/** [code point, byte length] of the valid UTF-8 encoding at `i` in byte string `s`, or null when there is none. */
function decodeOne(s, i) {
  const lead = s.charCodeAt(i);
  if (lead < 0x80) return [lead, 1];
  const len = lead >= 0xc2 && lead <= 0xdf ? 2 : lead >= 0xe0 && lead <= 0xef ? 3 : lead >= 0xf0 && lead <= 0xf4 ? 4 : 0;
  if (len === 0 || i + len > s.length) return null;
  const [lo, hi] = secondRange(lead);
  const second = s.charCodeAt(i + 1);
  if (second < lo || second > hi) return null;
  let cp = lead & (0x7f >> len);
  for (let j = 1; j < len; j += 1) {
    const b = s.charCodeAt(i + j);
    if (b < 0x80 || b > 0xbf) return null;
    cp = (cp << 6) | (b & 0x3f);
  }
  return [cp, len];
}

/** Byte string `s` as a Rego string: valid UTF-8 decoded, every invalid byte U+FFFD. */
export function stringOf(s) {
  let out = '';
  for (let i = 0; i < s.length;) {
    const decoded = decodeOne(s, i);
    if (decoded === null) {
      out += '\ufffd';
      i += 1;
    } else {
      out += String.fromCodePoint(decoded[0]);
      i += decoded[1];
    }
  }
  return out;
}

/** Go's strconv.Quote of byte string `s`: an invalid byte is \xNN, a valid rune is quoted as core/text.js does. */
export function quoteBytes(s) {
  let out = '"';
  for (let i = 0; i < s.length;) {
    const decoded = decodeOne(s, i);
    if (decoded === null) {
      out += `\\x${s.charCodeAt(i).toString(16).padStart(2, '0')}`;
      i += 1;
    } else {
      out += quote(String.fromCodePoint(decoded[0])).slice(1, -1);
      i += decoded[1];
    }
  }
  return `${out}"`;
}

const HOST_OK = "!$&'()*+,;=:<[]>\"";
const RESERVED = '$&+,/:;=?@';

/** Go's shouldEscape for the modes this leaf needs: 'path', 'host', 'zone', 'user' and 'fragment'. */
function shouldEscape(code, mode) {
  const c = String.fromCharCode(code);
  if (/[a-zA-Z0-9]/.test(c)) return false;
  if ((mode === 'host' || mode === 'zone') && HOST_OK.includes(c)) return false;
  if ('-_.~'.includes(c)) return false;
  if (RESERVED.includes(c)) {
    if (mode === 'path') return c === '?';
    if (mode === 'user') return '@/?:'.includes(c);
    return mode !== 'fragment';
  }
  return !(mode === 'fragment' && '!()*'.includes(c));
}

/** `s` escaped as Go's escape with encodePath: every byte shouldEscape takes becomes %XX, uppercase. */
export function escapePath(s) {
  let out = '';
  for (const c of s) {
    const code = c.charCodeAt(0);
    out += shouldEscape(code, 'path') ? `%${code.toString(16).toUpperCase().padStart(2, '0')}` : c;
  }
  return out;
}

/** The value of hex digit `c`, or -1 when it is not one. */
export const hexValue = (c) => {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'a' && c <= 'f') return c.charCodeAt(0) - 87;
  if (c >= 'A' && c <= 'F') return c.charCodeAt(0) - 55;
  return -1;
};

/** The byte a % escape at `i` in `s` decodes to, checked as Go's unescape checks it for `mode`. */
function escapeByte(s, i, mode) {
  const shown = s.slice(i, i + 3);
  const hi = i + 2 < s.length ? hexValue(s[i + 1]) : -1;
  const lo = i + 2 < s.length ? hexValue(s[i + 2]) : -1;
  if (hi < 0 || lo < 0) throw new ParseFailure(`invalid URL escape ${quoteBytes(shown)}`);
  const value = hi * 16 + lo;
  // In a host %-encoding is only for non-ASCII bytes, %25 (a literal %) apart; in a zone the decoded byte must
  // be one a host name could hold unescaped, a space apart.
  const badHost = mode === 'host' && hi < 8 && shown !== '%25';
  const badZone = mode === 'zone' && shown !== '%25' && value !== 0x20 && shouldEscape(value, 'host');
  if (badHost || badZone) throw new ParseFailure(`invalid URL escape ${quoteBytes(shown)}`);
  return String.fromCharCode(value);
}

/** Go's unescape(s, mode): %XX decoded, and in a host or zone a bare ASCII byte that shouldEscape is an error. */
export function unescape(s, mode) {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === '%') {
      out += escapeByte(s, i, mode);
      i += 2;
    } else if ((mode === 'host' || mode === 'zone') && c.charCodeAt(0) < 0x80 && shouldEscape(c.charCodeAt(0), mode)) {
      throw new ParseFailure(`invalid character ${quoteBytes(c)} in host name`);
    } else {
      out += c;
    }
  }
  return out;
}
