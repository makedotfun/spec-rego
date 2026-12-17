// L082-cidr: address ranges of an IPNet and the range-to-CIDR cover that OPA's
// internal/cidr/merge (GetAddressRange, GetPreviousIP, RangeToCIDRs) provides. Ranges are
// 16-byte addresses in Go's v4-mapped form for IPv4, and 16-byte IPv6 addresses otherwise.

import { ipMask, ipNetString, maskForBits, to4 } from './ip.js';

const MAPPED_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255];
const DEFAULT_V4 = [...MAPPED_PREFIX, 0, 0, 0, 0];
const DEFAULT_V6 = new Array(16).fill(0);

export function addressRange(net) {
  const first = ipMask(net.ip, net.mask);
  const last = ipMask(net.ip, net.mask);
  if (first === null || last === null) return null;
  const a = first.length === 4 ? [...MAPPED_PREFIX, ...first] : [...first];
  const b = last.length === 4 ? [...MAPPED_PREFIX, ...last] : [...last];
  for (let i = 0; i < net.mask.length; i += 1) {
    const inverted = (~net.mask[net.mask.length - 1 - i]) & 255;
    b[15 - i] |= inverted;
  }
  return { first: a, last: b };
}

export function compareBytes(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

export function previousIp(ip) {
  if (compareBytes(ip, DEFAULT_V4) === 0 || compareBytes(ip, DEFAULT_V6) === 0) return ip.slice();
  const prev = ip.slice();
  const lower = to4(ip) !== null ? 12 : 0;
  let overflow = false;
  for (let i = ip.length - 1; i >= lower; i -= 1) {
    if (overflow || i === ip.length - 1) prev[i] = (prev[i] + 255) & 255;
    overflow = ip[i] === 0 && prev[i] === 255;
  }
  return prev;
}

function valueOf(bytes) {
  let v = 0n;
  for (const b of bytes) v = (v << 8n) | BigInt(b);
  return v;
}

function bytesOf(value, length) {
  const out = new Array(length).fill(0);
  let v = value;
  for (let i = length - 1; i >= 0; i -= 1) {
    out[i] = Number(v & 255n);
    v >>= 8n;
  }
  return out;
}

function trailingZeros(x, bits) {
  if (x === 0n) return bits;
  let k = 0;
  while (k < bits && ((x >> BigInt(k)) & 1n) === 0n) k += 1;
  return k;
}

function coverLoop(a, b, bits, make) {
  const out = [];
  let cur = a;
  while (cur <= b) {
    const remaining = b - cur + 1n;
    const room = remaining.toString(2).length - 1;
    const hostBits = Math.min(trailingZeros(cur, bits), room);
    const prefix = bits - hostBits;
    out.push(make(cur, prefix));
    cur += 1n << BigInt(hostBits);
  }
  return out;
}

function v4String(value, prefix) {
  const v4 = bytesOf(value, 4);
  const net = { ip: [...MAPPED_PREFIX, ...v4], mask: maskForBits(prefix, 32), bits: prefix, bitLen: 32 };
  return ipNetString(net);
}

function v6String(value, prefix) {
  const net = { ip: bytesOf(value, 16), mask: maskForBits(prefix, 128), bits: prefix, bitLen: 128 };
  return ipNetString(net);
}

/** rangeToCidrs(first, last): the CIDR strings covering the inclusive range. */
export function rangeToCidrs(first, last) {
  const f4 = to4(first);
  if (f4 !== null) {
    const l4 = to4(last);
    const a = valueOf(f4);
    const b = l4 === null ? (1n << 32n) - 1n : valueOf(l4);
    return coverLoop(a, b, 32, v4String);
  }
  return coverLoop(valueOf(first), valueOf(last), 128, v6String);
}
