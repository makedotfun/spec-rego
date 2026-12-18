// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinSort (topdown/aggregates.go): the elements of an array or a set as an array in compare() order. An
// array is sorted by Array.Sorted, slices.SortFunc over ast.Compare, which is not stable: equal elements spelled
// apart (1 and 1.0) end where Go's pdqsort leaves them, so sort/pdqsort.js ports it. A set is already in that order.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray, isSet } from '../core/value.js';
import { sortFunc } from './sort/pdqsort.js';

function sort([x]) {
  if (isArray(x)) return arrayOf(sortFunc(x, compare));
  if (isSet(x)) return arrayOf(x.values());
  throw operandTypeError('sort', 1, x, 'set', 'array');
}

defineBuiltin('sort', { fn: sort });
