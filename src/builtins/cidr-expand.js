// L084-cidr-expand: net.cidr_expand. Its row is in DESIGN.md "Leaves".
//
// OPA's net.cidr_expand (topdown/builtins.go) parses the operand with Go's net.ParseCIDR and lists every
// address in the prefix, network and broadcast addresses included, in ascending order, each formatted as
// Go's net.IP.String formats it. A text ParseCIDR refuses is the eval_builtin_error
// `net.cidr_expand: invalid CIDR address: <text>` (Go's own message). Parsing/formatting is shared with
// L085-cidr-merge (the G06-cidr-sets group) in ./cidr-expand/ip.js.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { formatIP, masked, parseCIDR } from './cidr-expand/ip.js';

defineBuiltin('net.cidr_expand', {
  fn: ([v]) => {
    operandOf('net.cidr_expand', 1, v, 'string');
    const cidr = parseCIDR(v);
    if (cidr === null) throw builtinError('net.cidr_expand', `invalid CIDR address: ${v}`);
    const first = masked(cidr.addr, cidr.bits, cidr.prefix);
    const count = 1n << BigInt(cidr.bits - cidr.prefix);
    const out = [];
    for (let i = 0n; i < count; i += 1n) out.push(formatIP(cidr.version, first + i));
    return arrayOf(out);
  },
});
