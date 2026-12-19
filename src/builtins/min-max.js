// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's max/min (topdown/builtins.go: builtinMax, builtinMin) answer the greatest/least element of an array or
// set under ast.Compare, the total order of values, and are undefined on an empty collection. Any other operand
// is the eval_type_error `<name>: operand 1 must be one of {set, array} but got <type>`.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray } from '../core/value.js';

function extreme(name, [value], sign) {
  operandOf(name, 1, value, 'set', 'array');
  const items = isArray(value) ? value : value.values();
  let best;
  for (const item of items) {
    if (best === undefined || compare(item, best) * sign > 0) best = item;
  }
  return best;
}

defineBuiltin('max', { fn: (args) => extreme('max', args, 1) });
defineBuiltin('min', { fn: (args) => extreme('min', args, -1) });
