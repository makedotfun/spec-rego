// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// array.slice follows OPA's clamping, not JavaScript's negative indexing: a start at or past the stop, or both
// indices negative, answers the empty array; otherwise the start is clamped up to 0 and the stop down to the
// array's length. The indices are integers (builtins.IntOperand's reading of a number of integer value).

import { toBigInt } from '../core/number.js';
import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber } from '../core/value.js';

function array(name, pos, value) {
  if (!isArray(value)) throw operandTypeError(name, pos, value, 'array');
  return value;
}

// The index of operand `pos`, as a bigint so an index past the array's length clamps instead of overflowing.
function index(pos, value) {
  if (!isNumber(value)) throw operandTypeError('array.slice', pos, value, 'number');
  const n = toBigInt(value);
  if (n === null) throw operandError('array.slice', pos, 'must be integer number but got floating-point number');
  return n;
}

function slice([value, start, stop]) {
  const items = array('array.slice', 1, value);
  const from = index(2, start);
  const to = index(3, stop);
  if (from >= to || (from < 0n && to < 0n)) return arrayOf([]);
  const lo = from < 0n ? 0 : Number(from);
  const hi = to > BigInt(items.length) ? items.length : Number(to);
  return arrayOf(items.slice(lo, hi));
}

defineBuiltin('array.concat', {
  fn: ([a, b]) => arrayOf([...array('array.concat', 1, a), ...array('array.concat', 2, b)]),
});
defineBuiltin('array.slice', { fn: slice });
