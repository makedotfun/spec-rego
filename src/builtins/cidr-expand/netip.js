// Go's net.IP and net.IPNet as net.cidr_expand and net.cidr_merge use them: an IP is an array of 4 or 16 bytes, a
// mask likewise, and a network is {ip, mask}. These are Go's To4, Mask, Equal, CIDRMask, IPMask.Size, DefaultMask,
// IP.String (netip's text: dotted IPv4, also for an IPv4-mapped address; IPv6 in hex with the longest run of two or
// more zero groups as "::") and IPNet.String, which prints the network's own (unmasked) number.
//
// Ported from Go 1.27.4, src/net/ip.go and src/net/netip/netip.go. Copyright 2009, 2020 The Go Authors. All rights
// reserved. Licensed under the BSD 3-Clause License, as Go's LICENSE file reads.

export const V4_PREFIX = Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff]);

const startsV4 = (ip) => V4_PREFIX.every((b, i) => ip[i] === b);

/** IP.To4: the 4 bytes of an IPv4 address (4 bytes, or 16 in the mapped form), else null. */
export function to4(ip) {
  if (ip.length === 4) return ip;
  return ip.length === 16 && startsV4(ip) ? ip.slice(12) : null;
}

/** IP.Mask: the address under the mask, or null when their lengths do not fit. */
export function maskIP(ip, mask) {
  let [a, m] = [ip, mask];
  if (m.length === 16 && a.length === 4 && m.slice(0, 12).every((b) => b === 0xff)) m = m.slice(12);
  if (m.length === 4 && a.length === 16 && startsV4(a)) a = a.slice(12);
  return a.length === m.length ? a.map((b, i) => b & m[i]) : null;
}

/** IP.Equal: the same address, a 4-byte one equal to its mapped 16-byte form. */
export function equalIP(a, b) {
  if (a.length === b.length) return a.every((x, i) => x === b[i]);
  const [four, sixteen] = a.length === 4 ? [a, b] : [b, a];
  return four.length === 4 && sixteen.length === 16 && startsV4(sixteen) && four.every((x, i) => x === sixteen[12 + i]);
}

/** bytes.Compare. */
export function compareBytes(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return Math.sign(a.length - b.length);
}

/** net.CIDRMask(ones, bits). */
export function cidrMask(ones, bits) {
  return Array.from({ length: bits / 8 }, (_, i) => (0xff00 >> Math.min(8, Math.max(0, ones - 8 * i))) & 0xff);
}

/** IPMask.Size's ones: the leading one bits of a canonical mask, -1 for a non-canonical one. */
export function maskOnes(mask) {
  let ones = 0;
  let zeroSeen = false;
  for (const b of mask) {
    for (let bit = 7; bit >= 0; bit -= 1) {
      const set = (b >> bit) & 1;
      if (set && zeroSeen) return -1;
      if (set) ones += 1;
      else zeroSeen = true;
    }
  }
  return ones;
}

/** IP.DefaultMask: the class A, B or C mask (4 bytes) of an IPv4 address, else null. */
export function defaultMask(ip) {
  const v4 = to4(ip);
  if (v4 === null) return null;
  if (v4[0] < 0x80) return [0xff, 0, 0, 0];
  return v4[0] < 0xc0 ? [0xff, 0xff, 0, 0] : [0xff, 0xff, 0xff, 0];
}

/** netip's IPv6 text: hex groups, the first longest run of at least two zero groups as "::". */
function ipv6Text(ip) {
  const groups = Array.from({ length: 8 }, (_, g) => (ip[2 * g] << 8) | ip[2 * g + 1]);
  let [zStart, zEnd] = [-1, -1];
  for (let i = 0; i < 8; i += 1) {
    let j = i;
    while (j < 8 && groups[j] === 0) j += 1;
    if (j - i >= 2 && j - i > zEnd - zStart) [zStart, zEnd] = [i, j];
  }
  let out = '';
  for (let g = 0; g < 8; g += 1) {
    if (g === zStart) {
      out += '::';
      g = zEnd - 1;
    } else {
      if (g > 0 && g !== zEnd) out += ':';
      out += groups[g].toString(16);
    }
  }
  return out;
}

/** IP.String. */
export function ipText(ip) {
  if (ip.length === 0) return '<nil>';
  if (ip.length !== 4 && ip.length !== 16) return `?${ip.map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  const v4 = to4(ip);
  return v4 !== null ? v4.join('.') : ipv6Text(ip);
}

/** networkNumberAndMask: [number, mask] in matching lengths, or null. */
function numberAndMask(net) {
  const ip = to4(net.ip) ?? net.ip;
  let m = net.mask;
  if (ip.length !== 4 && ip.length !== 16) return null;
  if (m.length === 4 && ip.length !== 4) return null;
  if (m.length === 16 && ip.length === 4) m = m.slice(12);
  return m.length === 4 || m.length === 16 ? [ip, m] : null;
}

/** IPNet.Contains. */
export function netContains(net, address) {
  const [nn, m] = numberAndMask(net) ?? [];
  if (nn === undefined) return false;
  const ip = to4(address) ?? address;
  return ip.length === nn.length && ip.every((b, i) => (b & m[i]) === (nn[i] & m[i]));
}

/** IPNet.String: networkNumberAndMask, then the number and the prefix length (or the mask in hex). */
export function netText(net) {
  const [ip, m] = numberAndMask(net) ?? [];
  if (ip === undefined) return '<nil>';
  const ones = maskOnes(m);
  const tail = ones < 0 ? m.map((b) => b.toString(16).padStart(2, '0')).join('') : String(ones);
  return `${ipText(ip)}/${tail}`;
}
