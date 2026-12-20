// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's sort (topdown/builtins.go: builtinSort) takes an array or a set and answers an array of its elements in
// OPA's total order of values (ast.Compare: null < boolean < number < string < array < object < set, then within
// the type), duplicates kept. A set's elements already iterate in that order; an array's are sorted by
// core/value.js's compare(), which is that order. Any other operand is the eval_type_error
// `sort: operand 1 must be one of {array, set} but got <type>`; whether that error stops the query or only
// leaves the call undefined is the evaluator's strict switch, never this function's.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray, isSet } from '../core/value.js';

function sort([value]) {
  if (isSet(value)) return arrayOf(value.values());
  if (isArray(value)) return arrayOf([...value].sort(compare));
  throw operandTypeError('sort', 1, value, 'array', 'set');
}

defineBuiltin('sort', { fn: sort });
