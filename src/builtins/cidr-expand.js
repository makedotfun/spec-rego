// L084-cidr-expand: net.cidr_expand. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/cidr.go (builtinNetCIDRExpand): Go net.ParseCIDR, then from the masked
// network address increment the address bytes big-endian (incIP) while ipNet.Contains(ip),
// collecting each Go net.IP.String() form into a set. IPv4 addresses are dotted; IPv6 uses
// RFC 5952, and v4-mapped IPv6 prints as IPv4, as Go's net.IP.String does.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString, setOf } from '../core/value.js';
import { formatIP, netContains, parseCidrInternal } from './cidr.js';

function increment(ip) {
  for (let i = ip.length - 1; i >= 0; i -= 1) {
    ip[i] = (ip[i] + 1) & 255;
    if (ip[i] !== 0) return false;
  }
  return true;
}

defineBuiltin('net.cidr_expand', {
  fn: ([value]) => {
    const name = 'net.cidr_expand';
    if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
    const r = parseCidrInternal(value);
    if (r.error !== undefined) throw builtinError(name, r.error);
    const net = r.net;
    const ip = net.ip.slice();
    const out = [];
    while (netContains(net, ip)) {
      out.push(formatIP(ip));
      if (increment(ip)) break;
    }
    return setOf(out);
  },
});
