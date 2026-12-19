// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregates (topdown/aggregate.go) answer the greatest (max) or least (min) element of an array or a
// set under the total order of values (ast.Compare: null < boolean < number < string < array < object <
// set, then within the type), which core/value.js's compare() is. The elements may be of any type, mixed
// freely: max([1, "a", null, true]) is "a" and min of the same is null. Numbers compare by exact value, so
// 3.50 and 35e-1 are the same element for ordering, and of two equal elements the first in the array stands
// (a set holds each value once, in compare() order, so its extremes are its ends).
//
// An empty array or set has no extreme: the call is undefined, not an error, in strict mode too, and that
// undefined propagates through a surrounding array, object or call as any undefined does. A non-collection
// operand is refused with eval_type_error (`max: operand 1 must be one of {array, set} but got object`);
// whether that stops the query or only leaves the call undefined is the evaluator's business (DESIGN.md
// "Builtin errors").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray } from '../core/value.js';

function extreme(name, [collection], greatest) {
  operandOf(name, 1, collection, 'array', 'set');
  const elements = isArray(collection) ? collection : collection.values();
  if (elements.length === 0) return undefined;
  let best = elements[0];
  for (let i = 1; i < elements.length; i += 1) {
    const c = compare(elements[i], best);
    if (greatest ? c > 0 : c < 0) best = elements[i];
  }
  return best;
}

defineBuiltin('max', { fn: (args) => extreme('max', args, true) });
defineBuiltin('min', { fn: (args) => extreme('min', args, false) });
