// L047-array-concat-slice: array.concat, array.slice.
// OPA's array.concat and array.slice (topdown/array.go): concat joins two arrays; slice returns
// arr[start:stop] clamped to [0, arr.length] (empty when start >= stop).

import { isInteger, toBigInt } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

function intOperand(name, pos, raw) {
  const val = operandOf(name, pos, raw, 'number');
  if (!isInteger(val)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return toBigInt(val);
}

function builtinArrayConcat([a, b]) {
  const left = operandOf('array.concat', 1, a, 'array');
  const right = operandOf('array.concat', 2, b, 'array');
  return arrayOf([...left, ...right]);
}

function builtinArraySlice([rawArr, rawStart, rawStop]) {
  const arr = operandOf('array.slice', 1, rawArr, 'array');
  const startBig = intOperand('array.slice', 2, rawStart);
  const stopBig = intOperand('array.slice', 3, rawStop);
  const len = BigInt(arr.length);
  const start = startBig < 0n ? 0n : startBig > len ? len : startBig;
  const stop = stopBig < 0n ? 0n : stopBig > len ? len : stopBig;
  if (start >= stop) return arrayOf([]);
  return arrayOf(arr.slice(Number(start), Number(stop)));
}

defineBuiltin('array.concat', { fn: builtinArrayConcat });
defineBuiltin('array.slice', { fn: builtinArraySlice });
