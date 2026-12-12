// L038-arith: `+ - * / %` and unary minus. Integer operands compute exactly over
// arbitrary-precision integers; anything else (and division that does not come out
// whole) computes in OPA's 64-bit-mantissa binary float (arith/float.js). `minus`
// over sets is set difference.

import { compareNumbers, decimalOf, isInteger, num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, setOf } from '../core/value.js';
import { floatAdd, floatDiv, floatMul, floatOf, floatText, integerOf } from './arith/float.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
for (const name of ['plus', 'minus', 'mul', 'div', 'rem']) SIMPLE_BUILTINS.delete(name);

const isZero = (n) => decimalOf(n).sign === 0;

function floatBinary(op, a, b) {
  const x = floatOf(a);
  const y = floatOf(b);
  if (op === 'plus') return num(floatText(floatAdd(x, y)));
  if (op === 'minus') return num(floatText(floatAdd(x, { ...y, sign: -y.sign })));
  if (op === 'mul') return num(floatText(floatMul(x, y)));
  return num(floatText(floatDiv(x, y)));
}

function intBinary(op, x, y) {
  if (op === 'plus') return num(x + y);
  if (op === 'minus') return num(x - y);
  if (op === 'mul') return num(x * y);
  return x % y === 0n ? num(x / y) : null;
}

// plus/minus/mul/div over two numbers already checked to be numbers.
function numeric(op, a, b) {
  if (op === 'div' && isZero(b)) throw builtinError('div', 'divide by zero');
  const x = integerOf(a);
  const y = integerOf(b);
  if (x !== null && y !== null) {
    const exact = intBinary(op, x, y);
    if (exact !== null) return exact;
  }
  return floatBinary(op, a, b);
}

function checked(op, a, b) {
  operandOf(op, 1, a, 'number');
  operandOf(op, 2, b, 'number');
  return numeric(op, a, b);
}

function powmod(base, exp, mod) {
  let result = 1n % mod;
  let factor = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e % 2n === 1n) result = (result * factor) % mod;
    factor = (factor * factor) % mod;
    e /= 2n;
  }
  return result;
}

// Remainder when an operand's exponent is too large to build its integer.
function hugeRemainder(a, b) {
  const da = decimalOf(a);
  const db = decimalOf(b);
  const absA = num(a.text.replace('-', ''));
  const absB = num(b.text.replace('-', ''));
  if (compareNumbers(absA, absB) < 0) return a;
  const ka = da.exp - BigInt(da.digits.length);
  const kb = db.exp - BigInt(db.digits.length);
  const sign = da.sign < 0 ? '-' : '';
  if (ka >= kb) {
    const mod = BigInt(db.digits);
    const r = ((BigInt(da.digits) % mod) * powmod(10n, ka - kb, mod)) % mod;
    if (r === 0n) return num(0);
    return num(`${sign}${r}e${kb}`);
  }
  const denom = BigInt(db.digits + '0'.repeat(Number(kb - ka)));
  const r = (BigInt(da.digits) * 10n ** BigInt(Number(ka))) % denom;
  return num(BigInt(da.sign) * r);
}

function remainder(a, b) {
  operandOf('rem', 1, a, 'number');
  if (!isInteger(a)) throw builtinError('rem', 'modulo on floating-point number');
  operandOf('rem', 2, b, 'number');
  if (!isInteger(b)) throw builtinError('rem', 'modulo on floating-point number');
  if (isZero(b)) throw builtinError('rem', 'modulo by zero');
  const x = integerOf(a);
  const y = integerOf(b);
  if (x !== null && y !== null) return num(x % y);
  return hugeRemainder(a, b);
}

function minus(a, b) {
  if (isSet(a)) {
    operandOf('minus', 2, b, 'set');
    return setOf(a.values().filter((v) => !b.has(v)));
  }
  if (isNumber(a)) {
    operandOf('minus', 2, b, 'number');
    return numeric('minus', a, b);
  }
  return operandOf('minus', 1, a, 'number', 'set');
}

defineBuiltin('plus', { fn: ([a, b]) => checked('plus', a, b) });
defineBuiltin('minus', { fn: ([a, b]) => minus(a, b) });
defineBuiltin('mul', { fn: ([a, b]) => checked('mul', a, b) });
defineBuiltin('div', { fn: ([a, b]) => checked('div', a, b) });
defineBuiltin('rem', { fn: ([a, b]) => remainder(a, b) });

/** The RegoNumber a + b. */
export function add(a, b) {
  return checked('plus', a, b);
}

/** The RegoNumber a - b. */
export function subtract(a, b) {
  return checked('minus', a, b);
}

/** The RegoNumber a * b. */
export function multiply(a, b) {
  return checked('mul', a, b);
}

/** The RegoNumber a / b; throws div's errors. */
export function divide(a, b) {
  return checked('div', a, b);
}
