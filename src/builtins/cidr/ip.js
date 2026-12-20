// L082-cidr, the address parsers: Go's netip.ParseAddr (as net.ParseIP and net.ParseCIDR use it) in plain
// JavaScript. Its row is in DESIGN.md "Leaves".
//
// An IPv4 text is four decimal fields of 0..255 without leading zeros; an IPv6 text is hex groups of at most four
// digits, one `::` at most, an embedded IPv4 only in the last four bytes (anywhere after a `::`), no zone. net.ParseIP
// gives 16 bytes (IPv4 as ::ffff:a.b.c.d); net.ParseCIDR gives a 4-byte network for an IPv4 text and a 16-byte one
// for an IPv6 text, the mask a decimal of at most bits with leading zeros allowed.

import { maskIP } from './net.js';

const V4_PREFIX = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff]);

// hexDigit: the value of a hex digit character code, or -1.
function hexDigit(c) {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  return -1;
}

// parseIPv4Fields: netip.parseIPv4Fields over the whole text; the 4 bytes or null.
function parseIPv4Fields(s) {
  const out = new Uint8Array(4);
  let val = 0;
  let pos = 0;
  let digits = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x30 && c <= 0x39) {
      if (digits === 1 && val === 0) return null;
      val = val * 10 + (c - 0x30);
      digits++;
      if (val > 255) return null;
    } else if (c === 0x2e) {
      if (i === 0 || i === s.length - 1 || s[i - 1] === '.' || pos === 3) return null;
      out[pos++] = val;
      val = 0;
      digits = 0;
    } else {
      return null;
    }
  }
  if (pos < 3) return null;
  out[3] = val;
  return out;
}

// hexGroup: the leading hex group of `s` as { value, length }; null when it has more than four digits.
function hexGroup(s) {
  let length = 0;
  let value = 0;
  while (length < s.length) {
    const d = hexDigit(s.charCodeAt(length));
    if (d < 0) break;
    value = value * 16 + d;
    length++;
    if (length > 4) return null;
  }
  return { value, length };
}

// embeddedV4: the trailing a.b.c.d of an IPv6 text into st.ip; false when it is misplaced or malformed.
function embeddedV4(st) {
  if ((st.ellipsis < 0 && st.i !== 12) || st.i + 4 > 16) return false;
  const v4 = parseIPv4Fields(st.s);
  if (v4 === null) return false;
  st.ip.set(v4, st.i);
  st.i += 4;
  st.s = '';
  return true;
}

// v6Step: one hex group of st.s (or the embedded IPv4) and the separator after it; false on a syntax error.
function v6Step(st) {
  const g = hexGroup(st.s);
  if (g === null || g.length === 0) return false;
  if (g.length < st.s.length && st.s[g.length] === '.') return embeddedV4(st);
  st.ip[st.i] = g.value >> 8;
  st.ip[st.i + 1] = g.value & 0xff;
  st.i += 2;
  st.s = st.s.slice(g.length);
  if (st.s.length === 0) return true;
  if (st.s[0] !== ':' || st.s.length === 1) return false;
  st.s = st.s.slice(1);
  if (st.s[0] === ':') {
    if (st.ellipsis >= 0) return false;
    st.ellipsis = st.i;
    st.s = st.s.slice(1);
  }
  return true;
}

// parseIPv6: netip.parseIPv6 without zones; 16 bytes or null.
function parseIPv6(text) {
  if (text.includes('%')) return null;
  const st = { s: text, ip: new Uint8Array(16), i: 0, ellipsis: -1 };
  if (st.s.startsWith('::')) {
    st.ellipsis = 0;
    st.s = st.s.slice(2);
    if (st.s.length === 0) return st.ip;
  }
  while (st.i < 16 && st.s.length > 0) {
    if (!v6Step(st)) return null;
  }
  if (st.s.length !== 0) return null;
  if (st.i < 16) {
    if (st.ellipsis < 0) return null;
    const n = 16 - st.i;
    for (let j = st.i - 1; j >= st.ellipsis; j--) st.ip[j + n] = st.ip[j];
    st.ip.fill(0, st.ellipsis, st.ellipsis + n);
  } else if (st.ellipsis >= 0) {
    return null;
  }
  return st.ip;
}

// as16: the 16-byte form of 4 bytes (::ffff:a.b.c.d).
function as16(v4) {
  const out = new Uint8Array(16);
  out.set(V4_PREFIX);
  out.set(v4, 12);
  return out;
}

/** netip.ParseAddr without zones: `{ bytes (16), is4 }` or null. The first of `.`, `:` or `%` picks the form. */
export function parseAddr(text) {
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '.') {
      const v4 = parseIPv4Fields(text);
      return v4 === null ? null : { bytes: as16(v4), is4: true };
    }
    if (c === ':') {
      const v6 = parseIPv6(text);
      return v6 === null ? null : { bytes: v6, is4: false };
    }
    if (c === '%') return null;
  }
  return null;
}

/** net.ParseIP: the 16 bytes of an address text (IPv4 as ::ffff:a.b.c.d), or null. */
export function parseIP(text) {
  const addr = parseAddr(text);
  return addr === null ? null : addr.bytes;
}

// prefixLength: Go's dtoi over the whole mask text; null unless it is decimal digits below 0xFFFFFF.
function prefixLength(s) {
  if (!/^[0-9]+$/.test(s)) return null;
  let n = 0;
  for (const d of s) {
    n = n * 10 + (d.charCodeAt(0) - 0x30);
    if (n >= 0xffffff) return null;
  }
  return n;
}

/** net.CIDRMask: a mask of `ones` leading one bits over `bits` (32 or 128). */
export function cidrMask(ones, bits) {
  const out = new Uint8Array(bits / 8);
  let n = ones;
  for (let i = 0; i < out.length && n > 0; i++) {
    out[i] = n >= 8 ? 0xff : (0xff << (8 - n)) & 0xff;
    n -= 8;
  }
  return out;
}

/**
 * net.ParseCIDR: the network `{ ip, mask }` of a CIDR text (4 bytes each for an IPv4 text, 16 for IPv6, the ip
 * already masked), or null when the text is not one. The message for null is `invalid CIDR address: <text>`.
 */
export function parseCIDR(text) {
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = parseAddr(text.slice(0, slash));
  if (addr === null) return null;
  const bits = addr.is4 ? 32 : 128;
  const ones = prefixLength(text.slice(slash + 1));
  if (ones === null || ones > bits) return null;
  const mask = cidrMask(ones, bits);
  return { ip: maskIP(addr.bytes, mask), mask };
}
