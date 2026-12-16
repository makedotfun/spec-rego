// L047-array-concat-slice: `array.concat` and `array.slice`. Its row is in DESIGN.md "Leaves".
//
// OPA's array builtins (topdown/builtins.go: builtinArrayConcat, builtinArraySlice) both take arrays and build a
// new array; neither mutates its input. array.concat(a, b) is a's elements followed by b's. array.slice(arr,
// start, stop) is the elements from start up to but not including stop, with each index first clamped into
// [0, len(arr)]: a negative index becomes 0 (it never counts from the end) and an index past the end becomes
// len(arr), so a stop at or before the clamped start yields the empty array rather than an error.
//
// A wrong operand type throws the eval_type_error of core/operands.js (`<name>: operand <pos> must be <type> but
// got <type>`); whether that stops the query or only leaves the call undefined is the evaluator's business. A
// slice index must be a number and an integer: a non-number is refused as `number`, a non-integer number as
// `int` (OPA reads the index with ast.NumberToInt, which refuses both, in those words).

import { decimalOf, isInteger, toBigInt } from '../core/number.js';
import { operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber } from '../core/value.js';

/** A slice index as a bigint, or the type error OPA raises for it at `pos`. */
function indexOf(value, pos) {
  if (!isNumber(value)) throw operandTypeError('array.slice', pos, value, 'number');
  const n = toBigInt(value);
  if (n !== null) return n;
  // toBigInt also refuses an integer past its digit cap; such an index is still an
  // integer, so it clamps by its sign instead of erroring.
  if (isInteger(value)) return decimalOf(value).sign < 0 ? -1n : BigInt(Number.MAX_SAFE_INTEGER);
  throw operandTypeError('array.slice', pos, value, 'int');
}

/** `n` clamped into [0, length], as a JS array index. */
function clamp(n, length) {
  if (n < 0n) return 0;
  if (n > BigInt(length)) return length;
  return Number(n);
}

defineBuiltin('array.concat', {
  fn: ([a, b]) => arrayOf([
    ...operandOf('array.concat', 1, a, 'array'),
    ...operandOf('array.concat', 2, b, 'array'),
  ]),
});

defineBuiltin('array.slice', {
  fn: ([arr, start, stop]) => {
    const a = operandOf('array.slice', 1, arr, 'array');
    const from = clamp(indexOf(start, 2), a.length);
    const to = clamp(indexOf(stop, 3), a.length);
    return arrayOf(a.slice(from, to));
  },
});
