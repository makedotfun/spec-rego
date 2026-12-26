// OPA's internal/cidr/merge, ported line for line: GetAddressRange, GetPreviousIP, getNextIP, createSpanningCIDR,
// partitionCIDR and RangeToCIDRs over Go-style byte arrays (cidr-expand/netip.js). Go's math/big is BigInt here; as
// in Go, its Bytes() drop leading zeros, so a spanning IPv6 network can come out shorter than 16 bytes, and a range
// of such a network panics in Go (an index past a nil slice), which `goPanic` reports in Go's words.
//
// Copyright 2017-2020 Authors of Cilium. Licensed under the Apache License, Version 2.0 (the "License"); you may not
// use this file except in compliance with the License. You may obtain a copy of the License at
// http://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND,
// either express or implied. See the License for the specific language governing permissions and limitations under
// the License. Ported from Open Policy Agent v1.23.0, internal/cidr/merge/merge.go; see NOTICE.md.

import { RegoError } from '../../core/errors.js';
import { V4_PREFIX, cidrMask, compareBytes, equalIP, maskIP, maskOnes, to4 } from '../cidr-expand/netip.js';

const DEFAULT_V4 = [...V4_PREFIX, 0, 0, 0, 0];
const DEFAULT_V6 = new Array(16).fill(0);
const UPPER_V4 = [...V4_PREFIX, 255, 255, 255, 255];
const UPPER_V6 = new Array(16).fill(255);
const V4_ZEROES = new Array(10).fill(0);

function goPanic(message) {
  return new RegoError([{ code: 'eval_internal_error', message: `net.cidr_merge: runtime error: ${message}` }]);
}

/** big.Int.SetBytes. */
const bigOf = (bytes) => bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n);

/** big.Int.Bytes: big-endian, without leading zeros (empty for 0). */
function bytesOf(n) {
  const out = [];
  for (let v = n; v > 0n; v >>= 8n) out.unshift(Number(v & 0xffn));
  return out;
}

/** Left-pad to `len` bytes, as partitionCIDR does for IPv6. */
const padTo = (bytes, len) => (bytes.length >= len ? bytes : [...new Array(len - bytes.length).fill(0), ...bytes]);

/** GetAddressRange: the first and last addresses of the network, both 16 bytes. */
export function addressRange(net) {
  let first = maskIP(net.ip, net.mask);
  if (first === null) throw goPanic(`index out of range [15] with length 0`);
  let last = first.slice();
  if (first.length === 4) {
    first = [...V4_PREFIX, ...first];
    last = [...V4_PREFIX, ...last];
  }
  const m = net.mask;
  for (let i = 0; i < m.length; i += 1) {
    const at = 16 - i - 1;
    if (at < 0 || at >= last.length) throw goPanic(`index out of range [${at}] with length ${last.length}`);
    last[at] |= ~m[m.length - i - 1] & 0xff;
  }
  return [first, last];
}

/** GetPreviousIP. */
export function previousIP(ip) {
  if (equalIP(ip, DEFAULT_V4) || equalIP(ip, DEFAULT_V6)) return ip;
  const prev = ip.slice();
  let overflow = false;
  const lower = to4(ip) !== null ? 12 : 0;
  for (let i = ip.length - 1; i >= lower; i -= 1) {
    if (overflow || i === ip.length - 1) prev[i] = (prev[i] - 1) & 0xff;
    overflow = ip[i] === 0 && prev[i] === 255;
  }
  return prev;
}

/** getNextIP. */
function nextIP(ip) {
  if (equalIP(ip, UPPER_V4) || equalIP(ip, UPPER_V6)) return ip;
  if (ip.length !== 4 && ip.length !== 16) return ip;
  const next = ip.slice();
  for (let j = next.length - 1; j >= 0; j -= 1) {
    next[j] = (next[j] + 1) & 0xff;
    if (next[j] > 0) break;
  }
  return next;
}

/** createSpanningCIDR. */
function spanningCIDR(first, last) {
  const isV4 = to4(first) !== null;
  const bitLen = isV4 ? 32 : 128;
  let size = bitLen;
  const lowest = bigOf(first);
  let highest = bigOf(last);
  while (size > 0 && lowest < highest) {
    size -= 1;
    highest &= -(1n << BigInt(bitLen - size));
  }
  let ip = isV4 ? [...V4_ZEROES, ...bytesOf(highest)] : bytesOf(highest);
  if (ip.length === 0) ip = new Array(isV4 ? 4 : 16).fill(0);
  return { ip, mask: cidrMask(size, bitLen) };
}

/** The bytes partitionCIDR makes of a bound. */
const boundBytes = (n, isV4) => (isV4 ? [...V4_ZEROES, ...bytesOf(n)] : padTo(bytesOf(n), 16));

/** partitionCIDR: the networks of `target` left and right of `exclude`. */
function partitionCIDR(target, exclude) {
  const isV4 = to4(target.ip) !== null;
  const [targetFirst, targetLast] = addressRange(target);
  const [excludeFirst, excludeLast] = addressRange(exclude);
  const targetSize = Math.max(0, maskOnes(target.mask));
  const excludeSize = Math.max(0, maskOnes(exclude.mask));
  if (compareBytes(excludeLast, targetFirst) < 0) return [[], [target]];
  if (compareBytes(targetLast, excludeFirst) < 0) return [[target], []];
  if (targetSize >= excludeSize) return [[], []];
  const [left, right] = [[], []];
  const bitLen = isV4 ? 32 : 128;
  let prefix = targetSize + 1;
  let lower = bigOf(targetFirst);
  let upper = bigOf(targetFirst) + (1n << BigInt(bitLen - prefix));
  while (excludeSize >= prefix) {
    let matched;
    if (compareBytes(excludeFirst, boundBytes(upper, isV4)) >= 0) {
      left.push({ ip: boundBytes(lower, isV4), mask: cidrMask(prefix, bitLen) });
      matched = upper;
    } else {
      right.push({ ip: boundBytes(upper, isV4), mask: cidrMask(prefix, bitLen) });
      matched = lower;
    }
    prefix += 1;
    if (prefix > bitLen) break;
    lower = matched;
    upper = matched + (1n << BigInt(bitLen - prefix));
  }
  return [left, right];
}

/** A single-address network of `ip`, as RangeToCIDRs splits on. */
const hostNet = (ip) => {
  const bits = to4(ip) !== null ? 32 : 128;
  return { ip, mask: cidrMask(bits, bits) };
};

/** RangeToCIDRs: the networks that cover first..last exactly. */
export function rangeToCIDRs(first, last) {
  let spanning = spanningCIDR(first, last);
  const [spanFirst, spanLast] = addressRange(spanning);
  let list = [];
  if (compareBytes(spanFirst, first) < 0) {
    const [, right] = partitionCIDR(spanning, hostNet(previousIP(first)));
    if (right.length === 0) throw goPanic('index out of range [0] with length 0');
    list = right.slice(1);
    [spanning] = right;
  }
  if (compareBytes(spanLast, last) > 0) {
    const [left] = partitionCIDR(spanning, hostNet(nextIP(last)));
    return [...list, ...left];
  }
  return [...list, spanning];
}
