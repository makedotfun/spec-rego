// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's sort (topdown/builtins.go: builtinSort) takes an array or a set and answers its elements as an
// array in OPA's total order (ast.Compare): by type first (null, boolean, number, string, array, object,
// set), then within the type. core/value.js's compare() is that same order, and a set already iterates in
// it, so both operands are one sort by compare(). Any other operand is refused with eval_type_error
// `sort: operand 1 must be one of {array, set} but got <type>`, the order OPA's message lists them in.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray, isSet } from '../core/value.js';

function sort([value]) {
  if (isArray(value) || isSet(value)) return arrayOf([...value].sort(compare));
  throw operandTypeError('sort', 1, value, 'array', 'set');
}

defineBuiltin('sort', { fn: sort });
