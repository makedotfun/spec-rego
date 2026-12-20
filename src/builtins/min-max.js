// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregate builtins max and min answer the greatest / least element of an array or a set under OPA's
// total order of values (ast.Compare: null < boolean < number < string < array <
// object < set, then within the type), which core/value.js's compare() is. Only a strictly greater (resp.
// smaller) element replaces the one standing, so of equal extremes the first in the array stands, spelling
// included (`max([1.0, 1])` is `1.0`); a set holds one of each value and iterates in compare() order. An empty
// array or set has no extreme: the call is undefined (this function returns undefined), in strict mode too --
// it is not a builtin error. Any other operand is the eval_type_error
// `<name>: operand 1 must be one of {array, set} but got <type>`; whether that error stops the query or only
// leaves the call undefined is the evaluator's strict switch, never this function's.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray, isSet } from '../core/value.js';

/** The extreme element of `value` in the direction of `sign` (+1 max, -1 min), or undefined when it is empty. */
function extreme(name, [value], sign) {
  if (!isArray(value) && !isSet(value)) throw operandTypeError(name, 1, value, 'array', 'set');
  let best;
  for (const item of value) {
    if (best === undefined || compare(item, best) * sign > 0) best = item;
  }
  return best;
}

defineBuiltin('max', { fn: (args) => extreme('max', args, 1) });
defineBuiltin('min', { fn: (args) => extreme('min', args, -1) });
