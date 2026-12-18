// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregate builtins (topdown/aggregates.go: builtinMax, builtinMin) walk the operand in its own order
// (an array's order, a set's order of values) and keep the first element no later one beats, so of equal values
// written two ways (`1` and `1.0`) the first spelling stands. An empty array or set is undefined, not an error.
// Any other operand type is refused in OPA's words, `operand 1 must be one of {array, set} but got <its type>`.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isSet } from '../core/value.js';

function extreme(name, operand, sign) {
  const xs = operandOf(name, 1, operand, 'array', 'set');
  const items = isSet(xs) ? xs.values() : xs;
  let best;
  for (const x of items) {
    if (best === undefined || compare(x, best) * sign > 0) best = x;
  }
  return best;
}

defineBuiltin('max', { fn: ([xs]) => extreme('max', xs, 1) });
defineBuiltin('min', { fn: ([xs]) => extreme('min', xs, -1) });
