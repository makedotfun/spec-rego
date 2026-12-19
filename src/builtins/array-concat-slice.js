// L047-array-concat-slice: array.concat and array.slice. Its row is in DESIGN.md "Leaves".
//
// OPA's array.concat (topdown/builtins.go: builtinArrayConcat) is the two arrays joined. array.slice
// (builtinArraySlice) is the elements from the start index up to the stop index, both clamped into the array:
// a negative index counts as 0, an index past the end as the length, and a stop before the start gives the
// empty array. An index that is not an integer is refused.

import { toBigInt } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

function indexOf(pos, value, length) {
  operandOf('array.slice', pos, value, 'number');
  const index = toBigInt(value);
  if (index === null) throw operandError('array.slice', pos, 'must be int');
  if (index < 0n) return 0;
  return index > BigInt(length) ? length : Number(index);
}

defineBuiltin('array.concat', {
  fn: ([left, right]) => {
    operandOf('array.concat', 1, left, 'array');
    operandOf('array.concat', 2, right, 'array');
    return arrayOf([...left, ...right]);
  },
});

defineBuiltin('array.slice', {
  fn: ([array, start, stop]) => {
    operandOf('array.slice', 1, array, 'array');
    const from = indexOf(2, start, array.length);
    const to = indexOf(3, stop, array.length);
    return arrayOf(to <= from ? [] : array.slice(from, to));
  },
});
