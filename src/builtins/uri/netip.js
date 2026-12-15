// L072-uri helpers: the check Go's net/url makes on a bracketed host, netip.ParseAddr, with its error messages in
// its words (`ParseAddr("<in>"): <why>`, sometimes `(at "<rest>")`). Only whether the address parses, and whether
// it is IPv4, is wanted here; the address itself is never built. Strings are byte strings (uri/bytes.js).

import { UriError, quoteBytes } from './bytes.js';

function addrError(inText, msg, at = '') {
  const tail = at === '' ? '' : ` (at ${quoteBytes(at)})`;
  return new UriError(`ParseAddr(${quoteBytes(inText)}): ${msg}${tail}`);
}

const isDigit = (ch) => ch >= '0' && ch <= '9';

// netip's parseIPv4Fields over inText[off:end]: four decimal octets, no leading zero, none over 255.
function checkIPv4Fields(inText, off, end) {
  const s = inText.slice(off, end);
  let val = 0;
  let pos = 0;
  let digLen = 0;
  for (let i = 0; i < s.length; i++) {
    if (isDigit(s[i])) {
      if (digLen === 1 && val === 0) throw addrError(inText, 'IPv4 field has octet with leading zero');
      val = val * 10 + (s.charCodeAt(i) - 0x30);
      digLen += 1;
      if (val > 255) throw addrError(inText, 'IPv4 field has value >255');
    } else if (s[i] === '.') {
      if (i === 0 || i === s.length - 1 || s[i - 1] === '.') {
        throw addrError(inText, 'IPv4 field must have at least one digit', s.slice(i));
      }
      if (pos === 3) throw addrError(inText, 'IPv4 address too long');
      pos += 1;
      val = 0;
      digLen = 0;
    } else {
      throw addrError(inText, 'unexpected character', s.slice(i));
    }
  }
  if (pos < 3) throw addrError(inText, 'IPv4 address too short');
}

const hexDigit = (ch) => {
  if (isDigit(ch)) return ch.charCodeAt(0) - 0x30;
  if (ch >= 'a' && ch <= 'f') return ch.charCodeAt(0) - 0x57;
  if (ch >= 'A' && ch <= 'F') return ch.charCodeAt(0) - 0x37;
  return -1;
};

// One colon-separated group at the head of `s`: its digit count, refusing a group of more than four digits, a
// value past 16 bits, or no digits at all, as netip's parseIPv6 does.
function groupLength(inText, s) {
  let acc = 0;
  let off = 0;
  for (; off < s.length; off++) {
    const d = hexDigit(s[off]);
    if (d < 0) break;
    acc = (acc << 4) + d;
    if (off > 3) throw addrError(inText, 'each group must have 4 or less digits', s);
    if (acc > 0xffff) throw addrError(inText, 'IPv6 field has value >=2^16', s);
  }
  if (off === 0) throw addrError(inText, 'each colon-separated field must have at least one digit', s);
  return off;
}

// The trailing dotted quad of an IPv6 address, at group byte offset `i` of 16, `s` the unparsed rest and `zone`
// the zone already split off: it must replace the final two fields, with room for it.
function checkEmbeddedIPv4(inText, s, i, ellipsis, zone) {
  if (ellipsis < 0 && i !== 12) {
    throw addrError(inText, 'embedded IPv4 address must replace the final 2 fields of the address', s);
  }
  if (i + 4 > 16) throw addrError(inText, 'too many hex fields to fit an embedded IPv4 at the end of the address', s);
  const end = zone === '' ? inText.length : inText.length - zone.length - 1;
  checkIPv4Fields(inText, end - s.length, end);
}

// After a group, the rest `s` (starting at its colon): the rest past the colon, and whether that colon was half
// of a `::`, refusing a lone trailing colon and a second `::`.
function afterColon(inText, s, ellipsis) {
  if (s[0] !== ':') throw addrError(inText, 'unexpected character, want colon', s);
  if (s.length === 1) throw addrError(inText, 'colon must be followed by more characters', s);
  const rest = s.slice(1);
  if (rest[0] !== ':') return { rest, doubled: false };
  if (ellipsis >= 0) throw addrError(inText, 'multiple :: in address', rest);
  return { rest: rest.slice(1), doubled: true };
}

function checkIPv6(inText) {
  let s = inText;
  let zone = '';
  const pct = s.indexOf('%');
  if (pct !== -1) {
    zone = s.slice(pct + 1);
    s = s.slice(0, pct);
    if (zone === '') throw addrError(inText, 'zone must be a non-empty string');
  }
  let ellipsis = -1;
  if (s.startsWith('::')) {
    ellipsis = 0;
    s = s.slice(2);
    if (s === '') return;
  }
  let i = 0;
  while (i < 16) {
    const off = groupLength(inText, s);
    if (off < s.length && s[off] === '.') {
      checkEmbeddedIPv4(inText, s, i, ellipsis, zone);
      s = '';
      i += 4;
      break;
    }
    i += 2;
    s = s.slice(off);
    if (s === '') break;
    const next = afterColon(inText, s, ellipsis);
    if (next.doubled) ellipsis = i;
    s = next.rest;
    if (next.doubled && s === '') break;
  }
  if (s !== '') throw addrError(inText, 'trailing garbage after address', s);
  if (i < 16 && ellipsis < 0) throw addrError(inText, 'address string too short');
  if (i >= 16 && ellipsis >= 0) throw addrError(inText, 'the :: must expand to at least one field of zeros');
}

/**
 * Whether the byte string `s` is an IP address as netip.ParseAddr reads it: 'ipv4', 'ipv6', or its error thrown.
 * The first `.`, `:` or `%` decides which form it is taken for.
 */
export function parseAddrKind(s) {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '.') {
      checkIPv4Fields(s, 0, s.length);
      return 'ipv4';
    }
    if (s[i] === ':') {
      checkIPv6(s);
      return 'ipv6';
    }
    if (s[i] === '%') throw addrError(s, 'missing IPv6 address');
  }
  throw addrError(s, 'unable to parse IP');
}
