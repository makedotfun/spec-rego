// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and
// ParseIP). Their row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/cidr.go (getNetFromOperand, builtinNetCIDRContains, builtinNetCIDRIntersects,
// builtinNetCIDRIsValid, isPlainIPv6Net, ipv6NetContainsNet, getLastIP) with Go's net package:
// CIDR strings are masked to their network address (host bits dropped for the network, kept in
// the original bytes of a network), IPv4 and IPv6 never contain each other, plain IPv6 networks
// compare prefixes so the last address of ::/80 is not mistaken for a mapped IPv4 address.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { getLastIp, netContains, parseAddr, parseCidrInternal, plainV6Net, v6ContainsNet } from './cidr/ip.js';

export {
  formatIP,
  getLastIp,
  ipMask,
  ipNetString,
  maskForBits,
  netContains,
  parseAddr,
  parseCidrInternal,
  plainV6Net,
  to4,
  v6ContainsNet,
} from './cidr/ip.js';
export { addressRange, compareBytes, previousIp, rangeToCidrs } from './cidr/range.js';

// parseCIDR(text): the masked network of the CIDR `text` ({ip, bits, mask, bitLen, addr}), or null.
export function parseCIDR(text) {
  const r = parseCidrInternal(text);
  return r.error === undefined ? r.net : null;
}

// parseIP(text): the address of the IP `text` ({bytes}: 16 bytes in v4-in-v6 form), or null.
export function parseIP(text) {
  const parsed = parseAddr(text);
  return parsed === null ? null : { bytes: parsed.bytes };
}

function stringAt(name, value) {
  if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
  return value;
}

function netAt(name, value) {
  const text = stringAt(name, value);
  const r = parseCidrInternal(text);
  if (r.error !== undefined) throw builtinError(name, r.error);
  return r.net;
}

function contains(name, a, bText) {
  const ip = parseAddr(bText);
  if (ip !== null) return netContains(a, ip.bytes);
  const r = parseCidrInternal(bText);
  if (r.error !== undefined) {
    throw builtinError(name, `not a valid textual representation of an IP address or CIDR: ${bText}`);
  }
  const b = r.net;
  if (plainV6Net(a) && plainV6Net(b)) return v6ContainsNet(a, b);
  if (!netContains(a, b.ip)) return false;
  const last = getLastIp(b);
  if (last.error !== undefined) throw builtinError(name, last.error);
  return netContains(a, last.bytes);
}

defineBuiltin('net.cidr_is_valid', {
  fn: ([value]) => {
    if (!isString(value)) return false;
    return parseCidrInternal(value).error === undefined;
  },
});

defineBuiltin('net.cidr_contains', {
  fn: ([aValue, bValue]) => {
    const name = 'net.cidr_contains';
    const a = netAt(name, aValue);
    const b = stringAt(name, bValue);
    return contains(name, a, b);
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: ([aValue, bValue]) => {
    const name = 'net.cidr_intersects';
    const a = netAt(name, aValue);
    const b = netAt(name, bValue);
    return netContains(a, b.ip) || netContains(b, a.ip);
  },
});

