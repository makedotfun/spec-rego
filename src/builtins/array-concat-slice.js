// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// OPA's array.concat (topdown/builtins.go: builtinArrayConcat) joins two arrays. array.slice
// (builtinArraySlice) takes the elements from the start index up to the stop index, each index clamped into
// the array's range: a negative start counts as 0, a stop past the end as the length, and a stop at or before
// the start is the empty array. An index that is not an integer number is refused in OPA's words.

import { isInteger, toBigInt } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber, typeName } from '../core/value.js';

function index(name, pos, v) {
  if (!isNumber(v)) throw operandError(name, pos, `must be number but got ${typeName(v)}`);
  if (!isInteger(v)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return toBigInt(v);
}

defineBuiltin('array.concat', {
  fn: ([a, b]) => {
    operandOf('array.concat', 1, a, 'array');
    operandOf('array.concat', 2, b, 'array');
    return arrayOf([...a, ...b]);
  },
});

defineBuiltin('array.slice', {
  fn: ([a, start, stop]) => {
    operandOf('array.slice', 1, a, 'array');
    const lo = index('array.slice', 2, start);
    const hi = index('array.slice', 3, stop);
    const n = BigInt(a.length);
    const from = lo < 0n ? 0 : lo > n ? a.length : Number(lo);
    const to = hi < 0n ? 0 : hi > n ? a.length : Number(hi);
    return arrayOf(a.slice(from, Math.max(from, to)));
  },
});
