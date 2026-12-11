// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's sort (topdown/builtins.go builtinSort): the operand is an array or a set, and the result is an array of
// its elements in the total order of values (core/value.js compare()). An array keeps its duplicates; a set's
// elements are already unique, and stand in that order already.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';

function sort([x]) {
  operandOf('sort', 1, x, 'set', 'array');
  return isArray(x) ? arrayOf([...x].sort(compare)) : arrayOf(x.values());
}

defineBuiltin('sort', { fn: sort });
