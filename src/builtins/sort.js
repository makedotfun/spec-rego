// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's sort (topdown/builtins.go: builtinSort) takes an array or a set and answers an array of its elements in
// OPA's total order of values (ast.Compare: null, boolean, number, string, array, object, set), which is
// core/value.js compare(). The sort is stable, so values that compare equal (3.5 and 3.50) keep the order they
// were written in. Any other operand is the eval_type_error naming the two kinds it takes.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';

function sort([value]) {
  operandOf('sort', 1, value, 'array', 'set');
  const items = isArray(value) ? [...value] : [...value.values()];
  return arrayOf(items.sort(compare));
}

defineBuiltin('sort', { fn: sort });
