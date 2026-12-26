// L084-cidr-expand: net.cidr_expand. Its row is in DESIGN.md "Leaves"; it lands with L085 as claim group
// G06-cidr-sets.
//
// OPA's builtin (topdown/cidr.go): Go's net.ParseCIDR (cidr-expand/parse.js; a bad CIDR is the builtin error
// "invalid CIDR address: <text>"), then every address from the network number on, counting up byte-wise with carry while the
// network still holds it, as a set of Go IP.String texts (cidr-expand/netip.js). As in OPA, the count is not capped.
//
// Ported from Open Policy Agent v1.23.0, v1/topdown/cidr.go. Copyright 2016 The OPA Authors. All rights reserved.
// Licensed under the Apache License, Version 2.0; see NOTICE.md.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { setOf } from '../core/value.js';
import { netContains, ipText } from './cidr-expand/netip.js';
import { parseNet } from './cidr-expand/parse.js';

/** OPA's incIP: add one to the address, big-endian, in place. */
function incIP(ip) {
  for (let j = ip.length - 1; j >= 0; j -= 1) {
    ip[j] = (ip[j] + 1) & 0xff;
    if (ip[j] > 0) break;
  }
}

defineBuiltin('net.cidr_expand', {
  fn: (args) => {
    const text = operandOf('net.cidr_expand', 1, args[0], 'string');
    const net = parseNet(text);
    if (net === null) throw builtinError('net.cidr_expand', `invalid CIDR address: ${text}`);
    const out = [];
    for (const ip = net.ip.slice(); netContains(net, ip); incIP(ip)) out.push(ipText(ip));
    return setOf(out);
  },
});
