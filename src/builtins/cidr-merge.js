// L085-cidr-merge: net.cidr_merge. Its row is in DESIGN.md "Leaves".
//
// OPA's net.cidr_merge takes an array or set of CIDR texts (a bare IPv4 address counts as its classful
// network, Go's IP.DefaultMask: /8, /16 or /24 by first octet, so 192.0.128.0 and 192.0.129.0 merge to
// 192.0.128.0/23; a bare IPv6 address is refused, `net.cidr_merge: IPv6 invalid: needs prefix length`) and answers the smallest
// list of prefixes covering exactly the same addresses: overlapping and adjacent prefixes merge, host bits
// are masked off, IPv4-mapped IPv6 prefixes of length at least 96 normalise to IPv4 (so
// ::ffff:10.0.0.0/104 merges with 11.0.0.0/8 into 10.0.0.0/7), and the answer lists IPv4 prefixes first,
// each family in ascending address order. Parsing/formatting is shared with L084-cidr-expand (the
// G06-cidr-sets group) in ./cidr-expand/ip.js.

import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, isString } from '../core/value.js';
import { formatIP, masked, parseCIDR, parseIP } from './cidr-expand/ip.js';

const NAME = 'net.cidr_merge';

// One element as a normalised {version, addr (masked), bits, prefix}, or the builtin error OPA raises.
function prefixOf(text) {
  if (!text.includes('/')) {
    if (text.includes(':')) throw builtinError(NAME, 'IPv6 invalid: needs prefix length');
    const ip = parseIP(text);
    if (ip === null) throw builtinError(NAME, `${text} invalid: invalid IP address`);
    const first = Number(ip.addr >> 24n);
    const prefix = first < 128 ? 8 : first < 192 ? 16 : first < 224 ? 24 : null;
    if (prefix === null) throw builtinError(NAME, `${text} invalid: no default mask`);
    return { version: 4, addr: masked(ip.addr, 32, prefix), bits: 32, prefix };
  }
  const cidr = parseCIDR(text);
  if (cidr === null) throw builtinError(NAME, `${text} invalid: invalid CIDR address`);
  if (cidr.mapped && cidr.prefix >= 96) {
    const prefix = cidr.prefix - 96;
    return { version: 4, addr: masked(cidr.addr & 0xffffffffn, 32, prefix), bits: 32, prefix };
  }
  return { version: cidr.version, addr: masked(cidr.addr, cidr.bits, cidr.prefix), bits: cidr.bits, prefix: cidr.prefix };
}

// The merged [first, last] intervals of one family's prefixes, ascending.
function intervals(prefixes) {
  const spans = prefixes
    .map((p) => [p.addr, p.addr + (1n << BigInt(p.bits - p.prefix)) - 1n])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1));
  const out = [];
  for (const [first, last] of spans) {
    const top = out[out.length - 1];
    if (top && first <= top[1] + 1n) top[1] = last > top[1] ? last : top[1];
    else out.push([first, last]);
  }
  return out;
}

// The fewest prefixes covering [first, last] exactly, as "addr/prefix" texts.
function cover(version, bits, first, last) {
  const out = [];
  let at = first;
  while (at <= last) {
    let size = at === 0n ? 1n << BigInt(bits) : at & -at;
    while (at + size - 1n > last) size >>= 1n;
    const host = size.toString(2).length - 1;
    out.push(`${formatIP(version, at)}/${bits - host}`);
    at += size;
  }
  return out;
}

defineBuiltin(NAME, {
  fn: ([v]) => {
    operandOf(NAME, 1, v, 'array', 'set');
    const elements = isArray(v) ? v : isSet(v) ? v.values() : [];
    const prefixes = elements.map((el) => {
      if (!isString(el)) throw operandElementError(NAME, 1, v, el, 'string');
      return prefixOf(el);
    });
    const out = [];
    for (const version of [4, 6]) {
      const family = prefixes.filter((p) => p.version === version);
      if (family.length === 0) continue;
      for (const [first, last] of intervals(family)) out.push(...cover(version, family[0].bits, first, last));
    }
    return arrayOf(out);
  },
});
