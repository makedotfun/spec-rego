// L085-cidr-merge: net.cidr_merge. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/cidr.go (builtinNetCIDRMerge, generateIPNet, evalNetCIDRMerge, mergeCIDRs)
// and internal/cidr/merge: each element is a CIDR (network masked) or an IP (IPv4 takes its
// classful default mask, bare IPv6 is an error); ranges are sorted by last then first address
// and merged when the previous IP of a range reaches the previous range, then uncovered ranges
// become the minimal CIDR cover. The result is a set of Go net.IPNet strings.

import { builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isSet, isString, setOf } from '../core/value.js';
import {
  addressRange, compareBytes, ipNetString, parseAddr, parseCidrInternal, previousIp, rangeToCidrs, to4,
} from './cidr.js';

function defaultMask(bytes16) {
  const first = to4(bytes16)[0];
  if (first < 128) return [255, 0, 0, 0];
  if (first < 192) return [255, 255, 0, 0];
  return [255, 255, 255, 0];
}

function generateNet(name, value) {
  if (!isString(value)) throw builtinError(name, 'element must be string');
  const ip = parseAddr(value);
  if (ip !== null) {
    if (to4(ip.bytes) === null) throw builtinError(name, 'IPv6 invalid: needs prefix length');
    const mask = defaultMask(ip.bytes);
    return { ip: ip.bytes, mask, bits: mask.filter((b) => b === 255).length * 8, bitLen: 32 };
  }
  const r = parseCidrInternal(value);
  if (r.error !== undefined) throw builtinError(name, r.error);
  return r.net;
}

function collectNets(name, operand) {
  if (Array.isArray(operand)) return operand.map((v) => generateNet(name, v));
  if (isSet(operand)) return operand.values().map((v) => generateNet(name, v));
  throw builtinError(name, 'operand must be an array');
}

function mergeRanges(ranges) {
  ranges.sort((a, b) => compareBytes(a.last, b.last) || compareBytes(a.first, b.first));
  for (let i = ranges.length - 1; i > 0; i -= 1) {
    const prev = previousIp(ranges[i].first);
    if (compareBytes(prev, ranges[i - 1].last) <= 0) {
      const first = compareBytes(ranges[i - 1].first, ranges[i].first) < 0
        ? ranges[i - 1].first : ranges[i].first;
      const last = ranges[i].last.slice();
      ranges[i - 1] = { first, last, net: null };
      ranges.splice(i, 1);
    }
  }
  return ranges;
}

defineBuiltin('net.cidr_merge', {
  fn: ([operand]) => {
    const name = 'net.cidr_merge';
    const nets = collectNets(name, operand);
    const ranges = nets.map((net) => {
      const r = addressRange(net);
      return { first: r.first, last: r.last, net };
    });
    const out = [];
    for (const r of mergeRanges(ranges)) {
      if (r.net !== null) out.push(ipNetString(r.net));
      else out.push(...rangeToCidrs(r.first, r.last));
    }
    return setOf(out);
  },
});
