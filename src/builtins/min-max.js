// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// Each takes one array or set operand, checked with operandOf so a wrong type is OPA's
// eval_type_error (`max: operand 1 must be one of {array, set} but got object`), which the
// evaluator then treats as DESIGN.md "Builtin errors" decides. The answer is the greatest
// (max) or least (min) element under OPA's total order, core/value.js's compare(). An empty
// array or set has no such element: the call is undefined, which a builtin says by returning
// undefined (the evaluator emits no result for it).

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare } from '../core/value.js';

function extreme(name, xs, sign) {
  const items = [...operandOf(name, 1, xs, 'array', 'set')];
  if (items.length === 0) return undefined;
  let best = items[0];
  for (const item of items.slice(1)) {
    if (sign * compare(item, best) > 0) best = item;
  }
  return best;
}

defineBuiltin('max', { fn: ([xs]) => extreme('max', xs, 1) });
defineBuiltin('min', { fn: ([xs]) => extreme('min', xs, -1) });
