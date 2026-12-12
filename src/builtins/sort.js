// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// sort takes one array or set operand, checked with operandOf so a wrong type is OPA's
// eval_type_error (`sort: operand 1 must be one of {array, set} but got object`), which the
// evaluator then treats as DESIGN.md "Builtin errors" decides. The answer is a new array of
// the operand's elements in OPA's total order, core/value.js's compare(): null, then
// booleans, numbers, strings, arrays, objects and sets, each compared within its type.
// Duplicates in an array are kept; a set's elements are already distinct. An empty array
// or set sorts to the empty array.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare } from '../core/value.js';

defineBuiltin('sort', { fn: ([xs]) => [...operandOf('sort', 1, xs, 'array', 'set')].sort(compare) });
