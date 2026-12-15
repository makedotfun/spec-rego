// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (topdown/array.go): concat joins two arrays; slice clamps both indices into range
// (negative to 0, stop past the end to the length, start past stop to stop) and answers [] when
// start is at or past the length — that last check runs before the stop operand is read, so a
// bad stop is never reported then. Indices go through IntOperand: a non-number is a type error,
// a number that is not a 64-bit integer is "must be integer number but got floating-point number".

import { toBigInt } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

const MIN_INT = -(2n ** 63n);
const MAX_INT = 2n ** 63n - 1n;

function intOperand(name, pos, value) {
  operandOf(name, pos, value, 'number');
  const n = toBigInt(value);
  if (n === null || n < MIN_INT || n > MAX_INT) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return n;
}

function concat([a, b]) {
  operandOf('array.concat', 1, a, 'array');
  operandOf('array.concat', 2, b, 'array');
  return arrayOf([...a, ...b]);
}

function slice([arr, start, stop]) {
  operandOf('array.slice', 1, arr, 'array');
  const len = BigInt(arr.length);
  const from = intOperand('array.slice', 2, start);
  if (from >= len) return arrayOf([]);
  let to = intOperand('array.slice', 3, stop);
  if (to < 0n) to = 0n;
  else if (to > len) to = len;
  const begin = from < 0n ? 0n : from > to ? to : from;
  return arrayOf(arr.slice(Number(begin), Number(to)));
}

defineBuiltin('array.concat', { fn: concat });
defineBuiltin('array.slice', { fn: slice });
