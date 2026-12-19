// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's max/min (topdown/builtins.go: builtinMax, builtinMin) answer the greatest / least element of an
// array or a set under OPA's total order (ast.Compare), which core/value.js's compare already gives: by
// type first (null < boolean < number < string < array < object < set), then within the type. An empty
// array or set has no greatest or least element, so the call is undefined -- it returns undefined here,
// which the evaluator reads as no value, not as an error, even under strict builtin errors. Any other
// operand is refused in OPA's words, `max: operand 1 must be one of {array, set} but got <type>`, through
// core/operands.js; whether that error stops the query or only leaves the call undefined is the
// evaluator's business (DESIGN.md "Builtin errors").
//
// Of equal elements the first one stands: the scan replaces the answer only on a strict comparison, so
// max([1.0, 1]) is 1.0, the spelling that came first. A set holds one spelling of each value already and
// iterates in compare() order (core/value.js), so its least element is its first and its greatest its
// last.
//
// The evaluator answers some builtins inside itself as a stopgap until their leaf lands
// (eval/eval/builtins.js SIMPLE_BUILTINS, as count was before L043-count). Registering the table entry
// alone would never be reached for a name the stopgap holds, so this module also retires max and min
// from SIMPLE_BUILTINS -- a no-op for a name it does not hold -- and from then on the evaluator's
// builtin-table path (output argument, strict errors and all) calls the functions below, which is the
// form DESIGN.md "Builtins" gives a builtin.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

SIMPLE_BUILTINS.delete('max');
SIMPLE_BUILTINS.delete('min');

function extreme(name, value, sign) {
  const collection = operandOf(name, 1, value, 'array', 'set');
  if (!isArray(collection)) {
    const values = collection.values();
    if (values.length === 0) return undefined;
    return sign > 0 ? values[values.length - 1] : values[0];
  }
  if (collection.length === 0) return undefined;
  let best = collection[0];
  for (let i = 1; i < collection.length; i++) {
    if (sign * compare(collection[i], best) > 0) best = collection[i];
  }
  return best;
}

defineBuiltin('max', { fn: ([value]) => extreme('max', value, 1) });
defineBuiltin('min', { fn: ([value]) => extreme('min', value, -1) });
