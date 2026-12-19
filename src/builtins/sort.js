// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's sort (topdown/builtins.go: builtinSort) answers the elements of an array or set as an array in
// ast.Compare order, the total order of values (null < boolean < number < string < array < object < set).
// Any other operand is the eval_type_error `sort: operand 1 must be one of {set, array} but got <type>`.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';

function sort([value]) {
  operandOf('sort', 1, value, 'set', 'array');
  const items = isArray(value) ? [...value] : [...value.values()];
  return arrayOf(items.sort(compare));
}

defineBuiltin('sort', { fn: sort });
