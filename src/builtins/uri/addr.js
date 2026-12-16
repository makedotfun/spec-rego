// L072-uri: netip.ParseAddr, for the bracketed-host check in ../uri.js. Its row is in DESIGN.md "Leaves".
//
// Only whether an address parses, whether it is IPv4, and Go's error text when it does not are needed, so
// this is ParseAddr's decision procedure with its messages, not an address value.

import { quote } from '../../core/text.js';

// netip.ParseAddr's error text for `input`, or null (with is4) when it parses. Only the bracketed-host check
// needs it, so the messages are netip's own.
function addrError(input, msg, at) {
  return `ParseAddr(${quote(input)}): ${msg}${at === undefined ? '' : ` (at ${quote(at)})`}`;
}
function ipv4Error(input, s) {
  let val = 0;
  let pos = 0;
  let digLen = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c >= '0' && c <= '9') {
      if (digLen === 1 && val === 0) return addrError(input, 'IPv4 field has octet with leading zero');
      val = val * 10 + (c.charCodeAt(0) - 48);
      digLen += 1;
      if (val > 255) return addrError(input, 'IPv4 field has value >255');
    } else if (c === '.') {
      if (i === 0 || i === s.length - 1 || s[i - 1] === '.') {
        return addrError(input, 'IPv4 field must have at least one digit', s.slice(i));
      }
      if (pos === 3) return addrError(input, 'IPv4 address too long');
      pos += 1;
      val = 0;
      digLen = 0;
    } else return addrError(input, 'unexpected character', s.slice(i));
  }
  return pos < 3 ? addrError(input, 'IPv4 address too short') : null;
}
// The zone and leading '::' of an IPv6 text: {s, ellipsis}, null for a bare '::', or the error text.
function ipv6Head(input) {
  const zoneAt = input.indexOf('%');
  if (zoneAt !== -1 && zoneAt === input.length - 1) return addrError(input, 'zone must be a non-empty string');
  let s = zoneAt === -1 ? input : input.slice(0, zoneAt);
  if (!s.startsWith('::')) return { s, ellipsis: -1 };
  s = s.slice(2);
  return s === '' ? null : { s, ellipsis: 0 };
}
function ipv6Error(input) {
  const head = ipv6Head(input);
  if (typeof head === 'string' || head === null) return head;
  let { s, ellipsis } = head;
  let i = 0;
  while (i < 16) {
    const m = /^[0-9A-Fa-f]+/.exec(s);
    if (m === null) return addrError(input, 'each colon-separated field must have at least one digit', s);
    if (m[0].length > 4) return addrError(input, 'each group must have 4 or less digits', s);
    const off = m[0].length;
    if (s[off] === '.') {
      if (ellipsis < 0 && i !== 12) {
        return addrError(input, 'embedded IPv4 address must replace the final 2 fields of the address', s);
      }
      if (i + 4 > 16) return addrError(input, 'too many hex fields to fit an embedded IPv4 at the end of the address', s);
      const err = ipv4Error(input, s);
      if (err !== null) return err;
      s = '';
      i += 4;
      break;
    }
    i += 2;
    s = s.slice(off);
    if (s === '') break;
    if (s[0] !== ':') return addrError(input, 'unexpected character, want colon', s);
    if (s.length === 1) return addrError(input, 'colon must be followed by more characters', s);
    s = s.slice(1);
    if (s[0] === ':') {
      if (ellipsis >= 0) return addrError(input, 'multiple :: in address', s);
      ellipsis = i;
      s = s.slice(1);
      if (s === '') break;
    }
  }
  return ipv6Tail(input, s, i, ellipsis);
}
function ipv6Tail(input, s, i, ellipsis) {
  if (s !== '') return addrError(input, 'trailing garbage after address', s);
  if (i < 16 && ellipsis < 0) return addrError(input, 'address string too short');
  if (i >= 16 && ellipsis >= 0) return addrError(input, 'the :: must expand to at least one field of zeros');
  return null;
}
// {is4} when netip.ParseAddr accepts `input`, else its error text.
export function parseAddr(input) {
  for (const c of input) {
    if (c === '.') return ipv4Error(input, input) ?? { is4: true };
    if (c === ':') return ipv6Error(input) ?? { is4: false };
    if (c === '%') return addrError(input, 'missing IPv6 address');
  }
  return addrError(input, 'unable to parse IP');
}
