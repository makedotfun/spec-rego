// L038-arith: plus, minus, mul, div, rem over arbitrary-precision
// numbers, plus set difference for minus. Semantics follow OPA's
// topdown/arithmetic.go over math/big: integer-valued operands compute
// exactly with big integers (div only inside its int32 window), other
// operands go through 64-bit-precision big.Float arithmetic, and the
// printed text of a result is part of the contract.

import { decimalOf, isInteger, num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoSet, setOf, typeName } from '../core/value.js';
import {
  floatAdd,
  floatDiv,
  floatMul,
  floatOf,
  floatSub,
  numberOfFloat,
} from './arith/float.js';

// Exact integer value of an integer-valued RegoNumber.
function integerOf(n) {
  const d = decimalOf(n);
  if (d.digits === '') return 0n;
  const zeros = d.exp - BigInt(d.digits.length);
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** zeros;
}

function bothIntegers(a, b) {
  return isInteger(a) && isInteger(b);
}

export function add(a, b) {
  if (bothIntegers(a, b)) return num(integerOf(a) + integerOf(b));
  return numberOfFloat(floatAdd(floatOf(a), floatOf(b)));
}

export function subtract(a, b) {
  if (bothIntegers(a, b)) return num(integerOf(a) - integerOf(b));
  return numberOfFloat(floatSub(floatOf(a), floatOf(b)));
}

export function multiply(a, b) {
  if (bothIntegers(a, b)) return num(integerOf(a) * integerOf(b));
  return numberOfFloat(floatMul(floatOf(a), floatOf(b)));
}

const INT32_MIN = -2147483648n;
const INT32_MAX = 2147483647n;

export function divide(a, b) {
  if (bothIntegers(a, b)) {
    const x = integerOf(a);
    const y = integerOf(b);
    if (y === 0n) builtinError('div', 'divide by zero');
    const inWindow =
      x >= INT32_MIN && x <= INT32_MAX && y >= INT32_MIN && y <= INT32_MAX;
    if (inWindow && x !== 0n && x % y === 0n) return num(x / y);
  } else if (decimalOf(b).digits === '') {
    builtinError('div', 'divide by zero');
  }
  return numberOfFloat(floatDiv(floatOf(a), floatOf(b)));
}

function remainder(a, b) {
  if (!bothIntegers(a, b)) {
    builtinError('rem', 'modulo on floating-point number');
  }
  const y = integerOf(b);
  if (y === 0n) builtinError('rem', 'modulo by zero');
  return num(integerOf(a) % y);
}

function numbers(name, args) {
  return [
    operandOf(name, 1, args[0], 'number'),
    operandOf(name, 2, args[1], 'number'),
  ];
}

defineBuiltin('plus', {
  fn: (args) => add(...numbers('plus', args)),
});

defineBuiltin('minus', {
  fn: (args) => {
    const [a, b] = args;
    if (a instanceof RegoSet) {
      operandOf('minus', 2, b, 'set');
      return setOf(a.values().filter((v) => !b.has(v)));
    }
    if (typeName(a) !== 'number') {
      operandOf('minus', 1, a, 'number', 'set');
    }
    operandOf('minus', 2, b, 'number');
    return subtract(a, b);
  },
});

defineBuiltin('mul', {
  fn: (args) => multiply(...numbers('mul', args)),
});

defineBuiltin('div', {
  fn: (args) => divide(...numbers('div', args)),
});

defineBuiltin('rem', {
  fn: (args) => remainder(...numbers('rem', args)),
});
