// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// The greatest (or least) element under OPA's value order (core/value.js compare). An empty array or set has no
// greatest element: the call is undefined. Any other operand is refused in OPA's words. Among elements that
// compare equal, OPA keeps the last one seen (max([1, 1.0]) is 1.0), so the scan below replaces on a tie.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray } from '../core/value.js';

function extreme(name, [v], sign) {
  operandOf(name, 1, v, 'array', 'set');
  const items = isArray(v) ? v : v.values();
  if (items.length === 0) return undefined;
  let best = items[0];
  for (const item of items) if (compare(item, best) * sign >= 0) best = item;
  return best;
}

defineBuiltin('max', { fn: (args, { name }) => extreme(name, args, 1) });
defineBuiltin('min', { fn: (args, { name }) => extreme(name, args, -1) });
