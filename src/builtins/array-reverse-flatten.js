// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// OPA's array.reverse (topdown/builtins.go: builtinArrayReverse) answers the array's elements in the opposite
// order, the elements themselves untouched. OPA's array.flatten (builtinArrayFlatten) splices each element
// that is itself an array into the result in place, exactly one level deep: a nested array's own array
// elements stay nested, and non-array elements pass through as they are. Anything but an array is refused
// with the operand error in OPA's words; whether that error stops the query or only leaves the call undefined
// is the evaluator's business, never this file's. An undefined argument never reaches the builtin.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

defineBuiltin('array.reverse', {
  fn: ([value]) => {
    operandOf('array.reverse', 1, value, 'array');
    return arrayOf([...value].reverse());
  },
});

defineBuiltin('array.flatten', {
  fn: ([value]) => {
    operandOf('array.flatten', 1, value, 'array');
    return arrayOf(value.flatMap((item) => (Array.isArray(item) ? item : [item])));
  },
});
