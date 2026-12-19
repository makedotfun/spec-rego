// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's sort (topdown/aggregate.go: builtinSort) answers a new array of an array's or a set's elements in
// the total order of values (ast.Compare: null < boolean < number < string < array < object < set, then
// within the type), which core/value.js's compare() is: numbers by exact value (3.5, 3.50 and 35e-1 sort as
// one value, duplicates kept), strings by code point, arrays element by element and then by length, objects
// pair by pair over their sorted keys, sets over their sorted elements, so an object sorts before a set.
// The operand, a frozen array or set (DESIGN.md "Values"), is never changed, and equal elements keep their
// input order. An empty array or set sorts to [].
//
// A non-collection operand is refused with eval_type_error (`sort: operand 1 must be one of {array, set} but
// got string`); whether that stops the query or only leaves the call undefined is the evaluator's business
// (DESIGN.md "Builtin errors").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';

function sort([collection]) {
  operandOf('sort', 1, collection, 'array', 'set');
  const elements = isArray(collection) ? [...collection] : [...collection.values()];
  elements.sort(compare);
  return arrayOf(elements);
}

defineBuiltin('sort', { fn: sort });
