// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregate (topdown/aggregates.go: builtinSort) answers the elements of an array or a
// set as an array in ast.Compare order, the total order of values: null < boolean < number <
// string < array < object < set, numbers by exact value, composites element by element, then
// by length or size. core/value.js's compare() is that order, and a set already iterates in
// it. Duplicates in an array are kept, and the sort is stable, so among elements equal by
// value the input order stands and each keeps its own spelling: sort([1.0, 1]) is [1.0, 1].
// Any other operand is the operand type error in OPA's words; whether that stops the query
// or leaves the call undefined is the evaluator's business.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray, isSet } from '../core/value.js';

function sort([xs]) {
  if (!isArray(xs) && !isSet(xs)) throw operandTypeError('sort', 1, xs, 'array', 'set');
  return arrayOf([...xs].sort(compare));
}

defineBuiltin('sort', { fn: sort });
