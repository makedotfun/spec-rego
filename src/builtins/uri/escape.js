// L072-uri helpers: Go net/url's percent-escaping, by component. shouldEscape is Go's table written as its rules
// (gen_encoding_table.go's reference implementation): alphanumerics and `-_.~` never escape; a host or zone also
// keeps the sub-delims and `:[]<>"`; the reserved `$&+,/:;=?@` escape only where the component gives them meaning;
// a fragment keeps `!()*` too, but not `'`. Everything else escapes, non-ASCII bytes included. unescape reports
// Go's errors in Go's words. All strings here are byte strings (uri/bytes.js).

import { UriError, quoteBytes } from './bytes.js';

const HOST_KEEP = "!$&'()*+,;=:[]<>\"";
const RESERVED = '$&+,/:;=?@';

const isAlnum = (c) => (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);

/** Whether byte `c` escapes in component `mode`: 'path', 'host', 'zone', 'user' or 'fragment'. */
export function shouldEscape(c, mode) {
  if (isAlnum(c)) return false;
  const ch = String.fromCharCode(c);
  if ((mode === 'host' || mode === 'zone') && HOST_KEEP.includes(ch)) return false;
  if ('-_.~'.includes(ch)) return false;
  if (RESERVED.includes(ch)) {
    if (mode === 'path') return ch === '?';
    if (mode === 'user') return ch === '@' || ch === '/' || ch === '?' || ch === ':';
    if (mode === 'fragment') return false;
    return true;
  }
  if (mode === 'fragment' && '!()*'.includes(ch)) return false;
  return true;
}

const UPPER = '0123456789ABCDEF';

/** The byte string `s` percent-escaped for component `mode`, hex digits upper-case as Go writes them. */
export function escapeBytes(s, mode) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out += shouldEscape(c, mode) ? `%${UPPER[c >> 4]}${UPPER[c & 15]}` : s[i];
  }
  return out;
}

export const isHex = (ch) => ch !== undefined && '0123456789abcdefABCDEF'.includes(ch);
export const hexValue = (ch) => '0123456789abcdef'.indexOf(ch.toLowerCase());

function escapeError(text) {
  return new UriError(`invalid URL escape ${quoteBytes(text)}`);
}

// The checks Go's unescape makes on one %-escape at `i` of `s`, by component: in a host an escape may only stand
// for a non-ASCII byte (or %25, a zone's percent); in a zone it may not introduce a byte a host could not hold,
// a space excepted.
function checkEscape(s, i, mode) {
  if (i + 2 >= s.length || !isHex(s[i + 1]) || !isHex(s[i + 2])) throw escapeError(s.slice(i, i + 3));
  const text = s.slice(i, i + 3);
  if (mode === 'host' && hexValue(s[i + 1]) < 8 && text !== '%25') throw escapeError(text);
  if (mode === 'zone' && text !== '%25') {
    const v = (hexValue(s[i + 1]) << 4) | hexValue(s[i + 2]);
    if (v !== 0x20 && shouldEscape(v, 'host')) throw escapeError(text);
  }
}

/** The byte string `s` with its %-escapes decoded for component `mode`, or Go's error for a bad escape or host byte. */
export function unescapeBytes(s, mode) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '%') {
      checkEscape(s, i, mode);
      out += String.fromCharCode((hexValue(s[i + 1]) << 4) | hexValue(s[i + 2]));
      i += 2;
    } else if ((mode === 'host' || mode === 'zone') && s.charCodeAt(i) < 0x80 && shouldEscape(s.charCodeAt(i), mode)) {
      throw new UriError(`invalid character ${quoteBytes(s[i])} in host name`);
    } else {
      out += s[i];
    }
  }
  return out;
}

/**
 * Whether the escaped path `s` may stand as it is (Go's validEncoded): the sub-delims, `:@`, brackets and `%` are
 * left alone, and no other byte may be one the path escaping would have escaped.
 */
export function validEncodedPath(s) {
  for (let i = 0; i < s.length; i++) {
    if ("!$&'()*+,;=:@[]%".includes(s[i])) continue;
    if (shouldEscape(s.charCodeAt(i), 'path')) return false;
  }
  return true;
}
