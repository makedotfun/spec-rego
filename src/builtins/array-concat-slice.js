// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// array.concat(a, b) is the elements of a followed by the elements of b, each element as it stands:
// nested arrays, objects and sets are elements, never flattened or merged, and duplicates stand.
//
// array.slice(a, start, stop) is the part of a from start (inclusive) to stop (exclusive). The indices
// do not count from the end: a negative start is clamped to 0 and a stop past the end is clamped to
// count(a), so array.slice([1, 2, 3, 4, 5], -1, 2) is [1, 2] and array.slice([1, 2, 3], 1, 1000) is
// [2, 3]. When start >= stop the result is [] — both indices negative, or start past the end, included.
// Clamping both indices into [0, count(a)] and then taking that range says the same thing for every
// pair of indices, which is how it is written below.
//
// An index must be an integer number, as OPA's IntOperand reads it: 1.0 and 1e2 are integers, while
// 1.5 is refused as a floating-point number and a non-number in the same words ("must be integer
// number but got ..."). An integer outside the range of a Go int (int64) does not convert either and
// is refused in those same floating-point words, however far past the array it would have clamped.
//
// Wrong operand types are the core operand type error under the builtin's own name; whether an error
// stops the query or only leaves the call undefined is the evaluator's business.

import { isInteger, toBigInt } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber, typeName } from '../core/value.js';

const MIN_INT = -(2n ** 63n);
const MAX_INT = 2n ** 63n - 1n;

function concat([a, b]) {
  operandOf('array.concat', 1, a, 'array');
  operandOf('array.concat', 2, b, 'array');
  return arrayOf([...a, ...b]);
}

/** Operand `pos` of array.slice as an index into an array of `length`, clamped into [0, length]. */
function index(pos, value, length) {
  if (!isNumber(value)) {
    throw operandError('array.slice', pos, `must be integer number but got ${typeName(value)}`);
  }
  const n = isInteger(value) ? toBigInt(value) : null;
  if (n === null || n < MIN_INT || n > MAX_INT) {
    throw operandError('array.slice', pos, 'must be integer number but got floating-point number');
  }
  if (n < 0n) return 0;
  if (n > BigInt(length)) return length;
  return Number(n);
}

function slice([a, start, stop]) {
  operandOf('array.slice', 1, a, 'array');
  const from = index(2, start, a.length);
  const to = index(3, stop, a.length);
  return arrayOf(a.slice(from, to));
}

defineBuiltin('array.concat', { fn: concat });
defineBuiltin('array.slice', { fn: slice });
