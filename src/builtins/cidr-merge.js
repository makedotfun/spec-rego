// L085-cidr-merge: net.cidr_merge. Its row is in DESIGN.md "Leaves"; it lands with L084 as claim group G06-cidr-sets.
//
// OPA's builtin (topdown/cidr.go). The operand is an array (in order) or a set (sorted); anything else is the builtin
// error "operand must be an array". Each element must be a string ("element must be string"):
//   - an IP (Go's net.ParseIP) is an IPv4 network of the address itself with its class A/B/C mask, unmasked, and an
//     IPv6 address is the error "IPv6 invalid: needs prefix length";
//   - otherwise a CIDR (Go's net.ParseCIDR), a bad one being "invalid CIDR address: <text>".
// The networks become first..last ranges, sorted by last then first; from the end, a range that starts at or before
// the address after the previous range's last is merged into that one. A range left alone keeps its network as
// given; a merged one becomes RangeToCIDRs (cidr-merge/merge.js). The result is the set of Go IPNet.String texts.
//
// Ported from Open Policy Agent v1.23.0, v1/topdown/cidr.go. Copyright 2016 The OPA Authors. All rights reserved.
// Licensed under the Apache License, Version 2.0; see NOTICE.md.

import { builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isSet, isString, setOf } from '../core/value.js';
import { compareBytes, defaultMask, netText, to4 } from './cidr-expand/netip.js';
import { parseIPBytes, parseNet } from './cidr-expand/parse.js';
import { addressRange, previousIP, rangeToCIDRs } from './cidr-merge/merge.js';

const NAME = 'net.cidr_merge';

/** generateIPNet. */
function networkOf(term) {
  if (!isString(term)) throw builtinError(NAME, 'element must be string');
  const ip = parseIPBytes(term);
  if (ip === null) {
    const net = parseNet(term);
    if (net === null) throw builtinError(NAME, `invalid CIDR address: ${term}`);
    return { ip: net.ip, mask: net.mask };
  }
  if (to4(ip) === null) throw builtinError(NAME, 'IPv6 invalid: needs prefix length');
  return { ip, mask: defaultMask(ip) };
}

const byLastThenFirst = (a, b) => compareBytes(a.last, b.last) || compareBytes(a.first, b.first);

/** mergeCIDRs. */
function mergeRanges(ranges) {
  ranges.sort(byLastThenFirst);
  for (let i = ranges.length - 1; i > 0; i -= 1) {
    const [prev, cur] = [ranges[i - 1], ranges[i]];
    if (compareBytes(previousIP(cur.first), prev.last) <= 0) {
      const first = compareBytes(prev.first, cur.first) < 0 ? prev.first : cur.first;
      ranges.splice(i - 1, 2, { first: first.slice(), last: cur.last.slice(), network: null });
    }
  }
  return ranges;
}

/** evalNetCIDRMerge. */
function merge(networks) {
  const ranges = networks.map((network) => {
    const [first, last] = addressRange(network);
    return { first, last, network };
  });
  return mergeRanges(ranges).flatMap((r) => (r.network !== null ? [r.network] : rangeToCIDRs(r.first, r.last)));
}

defineBuiltin(NAME, {
  fn: ([operand]) => {
    let terms;
    if (isArray(operand)) terms = operand;
    else if (isSet(operand)) terms = operand.values();
    else throw builtinError(NAME, 'operand must be an array');
    const networks = [];
    for (const term of terms) networks.push(networkOf(term));
    return setOf(merge(networks).map(netText));
  },
});
