// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// array.concat answers the two arrays joined. array.slice answers the elements from the start index up to but
// not including the stop index, both clamped into the array (a start past the stop is the empty array), as
// OPA's builtinArraySlice does over Go's slice bounds. A non-integer index is refused in OPA's words:
// `array.slice: operand <pos> must be integer number but got floating-point number`, and a non-number index
// `must be integer but got <type>`.

import { operandError, operandOf } from '../core/operands.js';
import { isInteger, toBigInt } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber, typeName } from '../core/value.js';

function indexOf(pos, value, length) {
  if (!isNumber(value)) throw operandError('array.slice', pos, `must be integer but got ${typeName(value)}`);
  if (!isInteger(value)) {
    throw operandError('array.slice', pos, 'must be integer number but got floating-point number');
  }
  const n = toBigInt(value);
  if (n < 0n) return 0;
  if (n > BigInt(length)) return length;
  return Number(n);
}

function concat([a, b]) {
  operandOf('array.concat', 1, a, 'array');
  operandOf('array.concat', 2, b, 'array');
  return arrayOf([...a, ...b]);
}

function slice([value, start, stop]) {
  operandOf('array.slice', 1, value, 'array');
  const from = indexOf(2, start, value.length);
  const to = indexOf(3, stop, value.length);
  return arrayOf(value.slice(from, Math.max(from, to)));
}

defineBuiltin('array.concat', { fn: concat });
defineBuiltin('array.slice', { fn: slice });
