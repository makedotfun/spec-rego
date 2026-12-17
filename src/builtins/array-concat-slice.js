// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/array.go (builtinArrayConcat, builtinArraySlice) and v1/topdown/builtins (IntOperand, which
// reads a number with util.Atoi64: digits with an optional sign, zeros allowed after a decimal point, at most 19
// characters after the sign); Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md).
// array.slice checks operand 1 and the start index, answers the empty array when the start is past the end
// (before checking the stop index), then clamps the stop to [0, len] and the start to [0, stop].

import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber } from '../core/value.js';

const EMPTY_ARRAY = arrayOf([]);

/** util.Atoi64 over a number's text: the signed 64-bit integer, or null (Go's IntOperand refusal). */
function atoi64(text) {
  const parts = /^([+-]?)([0-9]*)(?:\.(0*))?$/.exec(text);
  if (!parts) return null;
  const digitsAfterSign = text.length - parts[1].length;
  if (digitsAfterSign < 1 || digitsAfterSign > 19) return null;
  const value = parts[2] === '' ? 0n : BigInt(parts[2]);
  const neg = parts[1] === '-';
  const max = 1n << 63n;
  if (neg) return value <= max ? -value : null;
  return value < max ? value : null;
}

/** IntOperand: operand `pos` as an integer, with OPA's two refusals. */
function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const index = atoi64(value.text);
  if (index === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return index;
}

function concatArrays([a, b]) {
  if (!isArray(a)) throw operandTypeError('array.concat', 1, a, 'array');
  if (!isArray(b)) throw operandTypeError('array.concat', 2, b, 'array');
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  return arrayOf([...a, ...b]);
}

function sliceArray([arr, startValue, stopValue]) {
  if (!isArray(arr)) throw operandTypeError('array.slice', 1, arr, 'array');
  const start = intOperand('array.slice', 2, startValue);
  const length = BigInt(arr.length);
  if (start >= length) return EMPTY_ARRAY;
  const stop = intOperand('array.slice', 3, stopValue);
  const stopClamped = stop < 0n ? 0n : stop > length ? length : stop;
  const startClamped = start < 0n ? 0n : start > stopClamped ? stopClamped : start;
  if (startClamped === 0n && stopClamped >= length) return arr;
  return arrayOf(arr.slice(Number(startClamped), Number(stopClamped)));
}

defineBuiltin('array.concat', { fn: concatArrays });
defineBuiltin('array.slice', { fn: sliceArray });
