// L038-arith: Arithmetic: '+ - * / %' and unary minus.
//
// Numbers in this house are arbitrary-precision decimal texts. OPA's
// arithmetic works on three levels: exact integers (arbitrary size), and a
// 64-bit-precision floating point for anything else. The exact path applies
// to '+', '-', '*' whenever both operands are integers. Division has no
// exact path: only small integers that divide evenly stay integers, every
// other division is a 64-bit float division. Remainder needs integers and
// reports its own two errors. 'minus' is also set difference.
//
// The floating point here is implemented from scratch on BigInt: a value is
// a sign, a 64-bit significand and a binary exponent, rounded half-to-even
// to 64 significand bits after every operation, and printed with the
// shortest decimal that parses back to the same value. That mirrors OPA's
// default-precision float behaviour without borrowing any of its code.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { defineBuiltin } from '../core/registry.js';
import { decimalOf, num, toBigInt } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { isNumber, isSet, setOf } from '../core/value.js';

// Take the five names out of the evaluator's stopgap table so the builtin
// table path below is used instead (the L015 pattern).
for (const name of ['plus', 'minus', 'mul', 'div', 'rem']) {
  SIMPLE_BUILTINS.delete(name);
}

const TWO_POW_63 = 1n << 63n;
const TWO_POW_64 = 1n << 64n;
const MIN_SMALL = -2147483648n;
const MAX_SMALL = 2147483647n;

function bitLength(n) {
  return n.toString(2).length;
}

// e2 with 2^e2 <= num/den < 2^(e2+1); num and den are positive BigInts.
function floorLog2(num, den) {
  let e2 = BigInt(bitLength(num) - bitLength(den));
  if (e2 >= 0n ? num < den << e2 : (num << -e2) < den) e2 -= 1n;
  if (e2 + 1n >= 0n ? num >= den << (e2 + 1n) : (num << -(e2 + 1n)) >= den) e2 += 1n;
  return e2;
}

// Round the exact positive rational num/den to a 64-bit float:
// {mant, exp} with value = mant * 2^exp and 2^63 <= mant < 2^64.
function roundTo64(num, den) {
  const e2 = floorLog2(num, den);
  const shift = e2 - 63n;
  let d;
  let q;
  let r;
  if (shift >= 0n) {
    d = den << shift;
    q = num / d;
    r = num % d;
  } else {
    d = den;
    q = (num << -shift) / d;
    r = (num << -shift) % d;
  }
  if (2n * r > d || (2n * r === d && q % 2n === 1n)) q += 1n;
  if (q === TWO_POW_64) return { mant: TWO_POW_63, exp: shift + 1n };
  return { mant: q, exp: shift };
}

// A 64-bit float: {sign, mant, exp}; value = sign * mant * 2^exp.
// A zero carries its sign (negative zero prints as '-0').
function floatFromDecimal(digits, exp10) {
  // value = digits * 10^exp10, digits a positive BigInt, exp10 a BigInt.
  let n;
  let d;
  if (exp10 >= 0n) {
    n = digits * 10n ** exp10;
    d = 1n;
  } else {
    n = digits;
    d = 10n ** -exp10;
  }
  return roundTo64(n, d);
}

// Parse a RegoNumber to a 64-bit float. The sign of a zero comes from the
// number's text, so '-0.0' stays negative.
function floatOf(n) {
  const dec = decimalOf(n);
  if (dec.sign === 0) {
    return { sign: n.text.startsWith('-') ? -1 : 1, mant: 0n, exp: 0n };
  }
  const digits = BigInt(dec.digits);
  const exp10 = dec.exp - BigInt(dec.digits.length);
  const { mant, exp } = floatFromDecimal(digits, exp10);
  return { sign: dec.sign, mant, exp };
}

function floatNeg(f) {
  return { sign: -f.sign, mant: f.mant, exp: f.exp };
}

// Round the exact signed integer S times 2^e to a 64-bit float.
function normalizeSigned(S, e) {
  const sign = S < 0n ? -1 : 1;
  const { mant, exp } = roundTo64(S < 0n ? -S : S, 1n);
  return { sign, mant, exp: exp + e };
}

function floatAdd(a, b) {
  if (a.mant === 0n && b.mant === 0n) {
    return { sign: a.sign < 0 && b.sign < 0 ? -1 : 1, mant: 0n, exp: 0n };
  }
  if (a.mant === 0n) return b;
  if (b.mant === 0n) return a;
  const e = a.exp < b.exp ? a.exp : b.exp;
  const A = BigInt(a.sign) * a.mant << (a.exp - e);
  const B = BigInt(b.sign) * b.mant << (b.exp - e);
  const S = A + B;
  if (S === 0n) return { sign: 1, mant: 0n, exp: 0n };
  return normalizeSigned(S, e);
}

function floatSub(a, b) {
  return floatAdd(a, floatNeg(b));
}

function floatMul(a, b) {
  if (a.mant === 0n || b.mant === 0n) {
    return { sign: a.sign * b.sign, mant: 0n, exp: 0n };
  }
  return normalizeSigned(BigInt(a.sign * b.sign) * a.mant * b.mant, a.exp + b.exp);
}

function floatDiv(a, b) {
  // b is never zero here (the caller reports divide by zero first).
  if (a.mant === 0n) return { sign: a.sign * b.sign, mant: 0n, exp: 0n };
  const { mant, exp } = roundTo64(a.mant, b.mant);
  return { sign: a.sign * b.sign, mant, exp: exp + a.exp - b.exp };
}

// The exact value of a float as a positive rational num/den.
function floatParts(f) {
  if (f.exp >= 0n) return { num: f.mant << f.exp, den: 1n };
  return { num: f.mant, den: 1n << -f.exp };
}

// Is 10^e10 <= num/den, exactly (num and den are positive BigInts)?
function pow10AtLeast(e10, num, den) {
  if (e10 >= 0) return 10n ** BigInt(e10) * den <= num;
  return den <= num * 10n ** BigInt(-e10);
}

// Shortest decimal digits that parse back to this float at 64-bit
// precision, plus the decimal exponent e10 of the leading digit.
function shortestDigits(f) {
  const { num, den } = floatParts(f);
  const approx = (bitLength(num) - bitLength(den)) * Math.log10(2);
  let e10 = Math.floor(approx);
  while (pow10AtLeast(e10 + 1, num, den)) e10 += 1;
  while (!pow10AtLeast(e10, num, den)) e10 -= 1;
  for (let k = 1; k <= 25; k += 1) {
    const scale = e10 - k + 1;
    let N;
    let D;
    if (scale >= 0) {
      N = num;
      D = den * 10n ** BigInt(scale);
    } else {
      N = num * 10n ** BigInt(-scale);
      D = den;
    }
    let q = N / D;
    const r = N % D;
    if (2n * r > D || (2n * r === D && q % 2n === 1n)) q += 1n;
    let cand = q.toString();
    let e10k = e10;
    if (cand.length > k) {
      cand = '1' + '0'.repeat(k - 1);
      e10k = e10 + 1;
    }
    const back = floatFromDecimal(BigInt(cand), BigInt(e10k - k + 1));
    if (back.mant === f.mant && back.exp === f.exp) return { digits: cand, e10: e10k };
  }
  // 21 digits always round-trip; this is unreachable, but keep a fallback.
  return { digits: '1', e10: 0 };
}

// A float is integral when its exact value has no fractional part.
function isIntegral(f) {
  if (f.exp >= 0n) return true;
  return f.mant % (1n << -f.exp) === 0n;
}

// OPA's FloatToNumber: shortest digits; integral floats print in fixed
// notation, others in 'g' notation (exponent when e10 < -4 or e10 >= 6,
// with a signed two-digit exponent).
function floatText(f) {
  if (f.mant === 0n) return f.sign < 0 ? '-0' : '0';
  const { digits, e10 } = shortestDigits(f);
  const neg = f.sign < 0 ? '-' : '';
  if (isIntegral(f)) return neg + digits + '0'.repeat(Math.max(0, e10 - digits.length + 1));
  if (e10 < -4 || e10 >= 6) {
    const mant = digits.length > 1 ? digits[0] + '.' + digits.slice(1) : digits;
    const exp = e10 >= 0 ? '+' + String(e10).padStart(2, '0') : '-' + String(-e10).padStart(2, '0');
    return neg + mant + 'e' + exp;
  }
  if (e10 >= 0) {
    if (digits.length > e10 + 1) return neg + digits.slice(0, e10 + 1) + '.' + digits.slice(e10 + 1);
    return neg + digits + '0'.repeat(e10 + 1 - digits.length);
  }
  return neg + '0.' + '0'.repeat(-e10 - 1) + digits;
}

function numberOperands(name, a, b) {
  if (!isNumber(a)) throw operandTypeError(name, 1, a, 'number');
  if (!isNumber(b)) throw operandTypeError(name, 2, b, 'number');
}

function isZero(n) {
  return decimalOf(n).sign === 0;
}

export function add(a, b) {
  numberOperands('plus', a, b);
  const x = toBigInt(a);
  const y = toBigInt(b);
  if (x !== null && y !== null) return num(x + y);
  return num(floatText(floatAdd(floatOf(a), floatOf(b))));
}

export function subtract(a, b) {
  numberOperands('minus', a, b);
  const x = toBigInt(a);
  const y = toBigInt(b);
  if (x !== null && y !== null) return num(x - y);
  return num(floatText(floatSub(floatOf(a), floatOf(b))));
}

export function multiply(a, b) {
  numberOperands('mul', a, b);
  const x = toBigInt(a);
  const y = toBigInt(b);
  if (x !== null && y !== null) return num(x * y);
  return num(floatText(floatMul(floatOf(a), floatOf(b))));
}

export function divide(a, b) {
  numberOperands('div', a, b);
  if (isZero(b)) throw builtinError('div', 'divide by zero');
  const x = toBigInt(a);
  const y = toBigInt(b);
  if (x !== null && y !== null && x !== 0n && y !== 0n
    && x >= MIN_SMALL && x <= MAX_SMALL && y >= MIN_SMALL && y <= MAX_SMALL
    && x % y === 0n) {
    return num(x / y);
  }
  return num(floatText(floatDiv(floatOf(a), floatOf(b))));
}

function remValue(a, b) {
  numberOperands('rem', a, b);
  const x = toBigInt(a);
  const y = toBigInt(b);
  if (x === null || y === null) throw builtinError('rem', 'modulo on floating-point number');
  if (y === 0n) throw builtinError('rem', 'modulo by zero');
  return num(x % y);
}

function minusValue(a, b) {
  if (isNumber(a) && isNumber(b)) return subtract(a, b);
  if (isSet(a) && isSet(b)) return setOf([...a.values()].filter((v) => !b.has(v)));
  if (!isNumber(a) && !isSet(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
  if (isNumber(b)) throw operandTypeError('minus', 2, b, 'set');
  throw operandTypeError('minus', 2, b, 'number');
}

defineBuiltin('plus', { fn: ([a, b]) => add(a, b) });
defineBuiltin('minus', { fn: ([a, b]) => minusValue(a, b) });
defineBuiltin('mul', { fn: ([a, b]) => multiply(a, b) });
defineBuiltin('div', { fn: ([a, b]) => divide(a, b) });
defineBuiltin('rem', { fn: ([a, b]) => remValue(a, b) });
