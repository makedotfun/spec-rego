// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/cidr.go over Go's net package (parsing in ./cidr/ip.js, arithmetic in ./cidr/net.js). Both operands
// of cidr_contains and cidr_intersects are read as "operand 1" (so OPA), a bad CIDR is eval_builtin_error
// `invalid CIDR address: <text>`. cidr_contains takes an address or a CIDR as its second operand: an address is
// tested with IPNet.Contains; a CIDR that is neither is `not a valid textual representation of an IP address or
// CIDR: <text>`; two plain IPv6 networks compare by prefix; otherwise the network must hold both ends of the other.
// cidr_intersects holds when either network holds the other's first address. cidr_is_valid is false for anything
// that is not a CIDR text, a non-string included.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { parseCIDR, parseIP } from './cidr/ip.js';
import { lastIP, maskIP, maskOnes, netContains, to4 } from './cidr/net.js';

export { parseCIDR, parseIP };

/** The network of a CIDR text, or eval_builtin_error `<name>: invalid CIDR address: <text>`. */
export function cidrOf(name, text) {
  const net = parseCIDR(text);
  if (net === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return net;
}

// netOf: getNetFromOperand, the network of a string operand (always called operand 1).
function netOf(name, value) {
  if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
  return cidrOf(name, value);
}

// isPlainIPv6: a 16-byte network that is not IPv4-mapped.
function isPlainIPv6(net) {
  return net.ip.length === 16 && net.mask.length === 16 && to4(net.ip) === null;
}

// ipv6Holds: whether the IPv6 network `a` holds all of `b`, by prefix.
function ipv6Holds(a, b) {
  if (maskOnes(a.mask) > maskOnes(b.mask)) return false;
  const masked = maskIP(b.ip, a.mask);
  return a.ip.every((byte, i) => byte === masked[i]);
}

/** builtinNetCIDRContains for the builtin `name`: whether the CIDR `a` holds the address or CIDR `b`. */
export function cidrContains(name, a, b) {
  const netA = netOf(name, a);
  if (!isString(b)) throw operandTypeError(name, 1, b, 'string');
  const ip = parseIP(b);
  if (ip !== null) return netContains(netA, ip);
  const netB = parseCIDR(b);
  if (netB === null) {
    throw builtinError(name, `not a valid textual representation of an IP address or CIDR: ${b}`);
  }
  if (isPlainIPv6(netA) && isPlainIPv6(netB)) return ipv6Holds(netA, netB);
  return netContains(netA, netB.ip) && netContains(netA, lastIP(netB));
}

defineBuiltin('net.cidr_is_valid', { fn: ([v]) => isString(v) && parseCIDR(v) !== null });

defineBuiltin('net.cidr_contains', { fn: ([a, b]) => cidrContains('net.cidr_contains', a, b) });

defineBuiltin('net.cidr_intersects', {
  fn: ([a, b]) => {
    const netA = netOf('net.cidr_intersects', a);
    const netB = netOf('net.cidr_intersects', b);
    return netContains(netA, netB.ip) || netContains(netB, netA.ip);
  },
});
