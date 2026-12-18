// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// OPA's array.reverse (topdown/builtins.go: builtinArrayReverse) is the array back to front. array.flatten
// (builtinArrayFlatten) flattens one level: each element that is itself an array contributes its elements,
// every other element stands as it is.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

defineBuiltin('array.reverse', {
  fn: ([a]) => {
    operandOf('array.reverse', 1, a, 'array');
    return arrayOf([...a].reverse());
  },
});

defineBuiltin('array.flatten', {
  fn: ([a]) => {
    operandOf('array.flatten', 1, a, 'array');
    return arrayOf(a.flatMap((v) => (isArray(v) ? [...v] : [v])));
  },
});
