// L047-array-concat-slice: array.concat, array.slice.
import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandError } from '../core/operands.js';
import { arrayOf } from '../core/value.js';
import { isInteger, toBigInt } from '../core/number.js';

function indexOf(name, pos, value, len) {
  operandOf(name, pos, value, 'number');
  if (!isInteger(value)) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  const n = toBigInt(value);
  if (n === null) return value.text.startsWith('-') ? 0 : len;
  if (n < 0n) return 0;
  if (n > BigInt(len)) return len;
  return Number(n);
}

defineBuiltin('array.concat', {
  fn: ([a, b]) => {
    operandOf('array.concat', 1, a, 'array');
    operandOf('array.concat', 2, b, 'array');
    return arrayOf([...a, ...b]);
  },
});

defineBuiltin('array.slice', {
  fn: ([arr, start, stop]) => {
    operandOf('array.slice', 1, arr, 'array');
    const from = indexOf('array.slice', 2, start, arr.length);
    const to = indexOf('array.slice', 3, stop, arr.length);
    return arrayOf(arr.slice(from, Math.max(from, to)));
  },
});
