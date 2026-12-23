// L072-uri helper: Go's netip.ParseAddr, which net/url runs over an IP-literal host (the part in brackets) and
// whose error it wraps as `invalid host: ParseAddr("..."): ...`. Only validity and Is4 are wanted here, so the
// address itself is never built; the checks and their order are ParseAddr's, and so are the messages, the
// `(at "...")` tail included. The input is a byte string (see bytes.js).

import { ParseFailure, hexValue, quoteBytes } from './bytes.js';

/** Throws the ParseAddr failure for input `input`: `msg`, with the unparsed tail `at` when Go names one. */
function fail(input, msg, at = '') {
  const tail = at === '' ? '' : ` (at ${quoteBytes(at)})`;
  throw new ParseFailure(`invalid host: ParseAddr(${quoteBytes(input)}): ${msg}${tail}`);
}

/** Go's parseIPv4Fields over `s`, the errors naming the whole input `input` (an embedded IPv4 names the IPv6). */
function ipv4Fields(s, input) {
  let val = 0;
  let pos = 0;
  let digLen = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c >= '0' && c <= '9') {
      if (digLen === 1 && val === 0) fail(input, 'IPv4 field has octet with leading zero');
      val = val * 10 + c.charCodeAt(0) - 48;
      digLen += 1;
      if (val > 255) fail(input, 'IPv4 field has value >255');
    } else if (c === '.') {
      if (i === 0 || i === s.length - 1 || s[i - 1] === '.') {
        fail(input, 'IPv4 field must have at least one digit', s.slice(i));
      }
      if (pos === 3) fail(input, 'IPv4 address too long');
      pos += 1;
      val = 0;
      digLen = 0;
    } else {
      fail(input, 'unexpected character', s.slice(i));
    }
  }
  if (pos < 3) fail(input, 'IPv4 address too short');
}

/** The hex group at the head of `s`: its length, checked as parseIPv6 checks it (at most 4 digits, at most ffff). */
function hexGroup(s, input) {
  let acc = 0;
  let off = 0;
  for (; off < s.length; off += 1) {
    const digit = hexValue(s[off]);
    if (digit < 0) break;
    acc = acc * 16 + digit;
    if (off > 3) fail(input, 'each group must have 4 or less digits', s);
    if (acc > 0xffff) fail(input, 'IPv6 field has value >=2^16', s);
  }
  if (off === 0) fail(input, 'each colon-separated field must have at least one digit', s);
  return off;
}

/** The embedded IPv4 at the head of `s`, at byte offset `i` of the address with ellipsis at `ellipsis`. */
function embeddedIPv4(s, input, i, ellipsis) {
  if (ellipsis < 0 && i !== 12) {
    fail(input, 'embedded IPv4 address must replace the final 2 fields of the address', s);
  }
  if (i + 4 > 16) fail(input, 'too many hex fields to fit an embedded IPv4 at the end of the address', s);
  ipv4Fields(s, input);
}

/** Go's parseIPv6: whether `input` is an IPv6 address, zone and all; throws the ParseAddr failure when not. */
function parseIPv6(input) {
  let s = input;
  const zoneAt = s.indexOf('%');
  if (zoneAt !== -1) {
    if (zoneAt === s.length - 1) fail(input, 'zone must be a non-empty string');
    s = s.slice(0, zoneAt);
  }
  let ellipsis = -1;
  if (s.startsWith('::')) {
    ellipsis = 0;
    s = s.slice(2);
    if (s === '') return;
  }
  let i = 0;
  while (i < 16) {
    const off = hexGroup(s, input);
    if (s[off] === '.') {
      embeddedIPv4(s, input, i, ellipsis);
      s = '';
      i += 4;
      break;
    }
    i += 2;
    s = s.slice(off);
    if (s === '') break;
    if (s[0] !== ':') fail(input, 'unexpected character, want colon', s);
    if (s.length === 1) fail(input, 'colon must be followed by more characters', s);
    s = s.slice(1);
    if (s[0] === ':') {
      if (ellipsis >= 0) fail(input, 'multiple :: in address', s);
      ellipsis = i;
      s = s.slice(1);
      if (s === '') break;
    }
  }
  if (s !== '') fail(input, 'trailing garbage after address', s);
  if (i < 16 && ellipsis < 0) fail(input, 'address string too short');
  if (i >= 16 && ellipsis >= 0) fail(input, 'the :: must expand to at least one field of zeros');
}

/**
 * Go's netip.ParseAddr(`s`): true when the address is an IPv4 one (which net/url then refuses in brackets),
 * false for IPv6, and a ParseFailure with net/url's `invalid host:` wrapping when it is neither. The first '.',
 * ':' or '%' in the string decides which form is tried, as ParseAddr's scan does.
 */
export function parseAddrIs4(s) {
  for (const c of s) {
    if (c === '.') {
      ipv4Fields(s, s);
      return true;
    }
    if (c === ':') {
      parseIPv6(s);
      return false;
    }
    if (c === '%') fail(s, 'missing IPv6 address');
  }
  return fail(s, 'unable to parse IP');
}
