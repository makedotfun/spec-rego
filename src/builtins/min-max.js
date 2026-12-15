// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregates (topdown/aggregates.go: builtinMinMax) walk the collection keeping the greatest
// (or least) element seen under ast.Compare, the total order of values: null < boolean < number <
// string < array < object < set, numbers by exact value, composites element by element. Elements of
// any type may be mixed, so there is no element type to refuse; core/value.js's compare() is that
// order, exact for numbers of any size or spelling. An element only replaces the one kept when it is
// strictly greater (or strictly less), so among equals the first stands and keeps its own spelling:
// max([1.0, 1]) is 1.0 and max([1, 1.0]) is 1. An empty array or set has no extreme and the call is
// undefined, which the evaluator reads from the undefined returned here; it is not an error, strict
// or not. Any other operand is the operand type error in OPA's words, and whether that stops the
// query or leaves the call undefined is the evaluator's business.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray, isSet } from '../core/value.js';

function extreme(name, xs, wantMax) {
  if (!isArray(xs) && !isSet(xs)) throw operandTypeError(name, 1, xs, 'array', 'set');
  let best;
  for (const x of xs) {
    if (best === undefined) {
      best = x;
    } else {
      const order = compare(x, best);
      if (wantMax ? order > 0 : order < 0) best = x;
    }
  }
  return best;
}

defineBuiltin('max', { fn: ([xs]) => extreme('max', xs, true) });
defineBuiltin('min', { fn: ([xs]) => extreme('min', xs, false) });
