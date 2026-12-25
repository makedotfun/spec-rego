// Go's net.ParseCIDR and net.ParseIP, over netip.ParseAddr, for net.cidr_expand and net.cidr_merge, which work on the
// network's number and mask as Go's byte slices (cidr-expand/netip.js): ParseIP answers 16 bytes, a parsed IPv4
// network's number and mask have 4, an IPv6 one's 16.
//
// Ported from Go 1.27.4, src/net/ip.go, src/net/parse.go and src/net/netip/netip.go.
// Copyright 2009, 2020 The Go Authors. All rights reserved. Licensed under the BSD 3-Clause License, as Go's LICENSE
// file reads.

import { V4_PREFIX, cidrMask, maskIP } from './netip.js';

/** parse.go's `big`: dtoi gives up at this value. */
const DTOI_BIG = 0xffffff;

const isDecimal = (c) => c >= '0' && c <= '9';
const hexValue = (c) => (/^[0-9a-fA-F]$/.test(c) ? parseInt(c, 16) : -1);

/** netip's parseIPv4Fields over in.slice(from, to): the 4 octets, or null. */
function ipv4Octets(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const octets = [];
  for (const p of parts) {
    // No empty field, no leading zero, decimal digits only, at most 255.
    if (p === '' || ![...p].every(isDecimal) || (p.length > 1 && p[0] === '0') || Number(p) > 255) return null;
    octets.push(Number(p));
  }
  return octets;
}

/** The 16-bit groups of one side of '::' (or of a whole address), the last possibly an embedded IPv4: bytes, or null. */
function groupBytes(side, allowV4) {
  if (side === '') return [];
  const groups = side.split(':');
  const out = [];
  for (let g = 0; g < groups.length; g += 1) {
    const field = groups[g];
    if (allowV4 && g === groups.length - 1 && field.includes('.')) {
      const v4 = ipv4Octets(field);
      if (v4 === null) return null;
      out.push(...v4);
    } else {
      if (field.length < 1 || field.length > 4 || ![...field].every((c) => hexValue(c) >= 0)) return null;
      const v = parseInt(field, 16);
      out.push(v >> 8, v & 0xff);
    }
  }
  return out;
}

/** netip's parseIPv6, zone split off: {bytes (16), zone}, or null. */
function ipv6Of(text) {
  const pct = text.indexOf('%');
  const zone = pct < 0 ? '' : text.slice(pct + 1);
  if (pct >= 0 && zone === '') return null;
  const s = pct < 0 ? text : text.slice(0, pct);
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = groupBytes(halves[0], halves.length === 1);
  const tail = halves.length === 2 ? groupBytes(halves[1], true) : [];
  if (head === null || tail === null) return null;
  const used = head.length + tail.length;
  // Without '::' the groups fill all 16 bytes; with it they leave at least one zero group for it.
  if (halves.length === 1 ? used !== 16 : used > 14) return null;
  const bytes = [...head, ...new Array(16 - used).fill(0), ...tail];
  return { bytes, zone, is4: false };
}

/** netip.ParseAddr: {bytes (16, an IPv4 address mapped), zone, is4}, or null when it fails. */
export function parseAddr(text) {
  const at = text.search(/[.:%]/);
  if (at < 0 || text[at] === '%') return null;
  if (text[at] === ':') return ipv6Of(text);
  const v4 = ipv4Octets(text);
  return v4 === null ? null : { bytes: [...V4_PREFIX, ...v4], zone: '', is4: true };
}

/** net.ParseIP: the 16 bytes of the address, or null (an address with a zone is none). */
export function parseIPBytes(text) {
  const a = parseAddr(text);
  return a === null || a.zone !== '' ? null : a.bytes;
}

/** parse.go's dtoi: [value, digits read, ok]. */
function dtoi(s) {
  let n = 0;
  let i = 0;
  for (; i < s.length && isDecimal(s[i]); i += 1) {
    n = n * 10 + Number(s[i]);
    if (n >= DTOI_BIG) return [DTOI_BIG, i, false];
  }
  return i === 0 ? [0, 0, false] : [n, i, true];
}

/** net.ParseCIDR: {ip (the network number), mask, bits (the prefix length)}, or null when it fails. */
export function parseNet(text) {
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = parseAddr(text.slice(0, slash));
  if (addr === null || addr.zone !== '') return null;
  const maskText = text.slice(slash + 1);
  const [n, read, ok] = dtoi(maskText);
  const bitLen = addr.is4 ? 32 : 128;
  if (!ok || read !== maskText.length || n > bitLen) return null;
  const mask = cidrMask(n, bitLen);
  return { ip: maskIP(addr.bytes, mask), mask, bits: n };
}
