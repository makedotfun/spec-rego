// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the
// text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 runs arithmetic in the narrowest representation that holds the operands exactly. Addition,
// subtraction, multiplication and remainder of two integers (in any spelling: `1.0`, `1e30`) are exact big-integer
// operations. Anything else, and division other than a small int32 quotient that comes out even with a nonzero
// dividend, goes through Go's math/big.Float at its default 64-bit mantissa: each operand is rounded to 64
// significant binary bits (nearest, ties to even), the operation is rounded again, and the result is written as
// Go's Float.Text does: 'f' with no exponent when the value is an integer, else 'g' with the shortest decimal
// that rounds back to the same 64-bit value, in exponent form outside [1e-4, 1e6). A float here is
// {sign, mant, exp}: sign * mant * 2^exp, mant a 64-bit integer (0 for a signed zero).

import { decimalOf, isInteger, num } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, setOf } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

// The evaluation core answers these five names itself as a stopgap until this leaf lands, with exact decimal
// arithmetic that is not OPA's; retiring them sends every call through the builtin table below.
for (const name of ['plus', 'minus', 'mul', 'div', 'rem']) SIMPLE_BUILTINS.delete(name);

const PREC = 64n;
const bitLen = (n) => (n === 0n ? 0 : n.toString(2).length);

// The float sign * mant * 2^exp (plus a sticky fraction of mant's last unit when sticky), rounded to a 64-bit
// mantissa, nearest with ties to even.
function rounded(sign, mant, exp, sticky = false) {
  if (mant === 0n) return { sign, mant: 0n, exp: 0 };
  let m = mant;
  let e = exp;
  const bits = BigInt(bitLen(m));
  if (bits > PREC) {
    const shift = bits - PREC;
    const kept = m >> shift;
    const dropped = m & ((1n << shift) - 1n);
    const half = 1n << (shift - 1n);
    const up = dropped > half || (dropped === half && (sticky || (kept & 1n) === 1n));
    m = up ? kept + 1n : kept;
    e += Number(shift);
    if (BigInt(bitLen(m)) > PREC) {
      m >>= 1n;
      e += 1;
    }
  } else if (bits < PREC) {
    m <<= PREC - bits;
    e -= Number(PREC - bits);
  }
  return { sign, mant: m, exp: e };
}

// The 64-bit float nearest the rational sign * numerator / denominator (both positive).
function floatOfRational(sign, numerator, denominator) {
  if (numerator === 0n) return { sign, mant: 0n, exp: 0 };
  const shift = 80 - (bitLen(numerator) - bitLen(denominator));
  let q;
  let rem;
  if (shift >= 0) {
    const scaled = numerator << BigInt(shift);
    q = scaled / denominator;
    rem = scaled % denominator;
  } else {
    const scaled = denominator << BigInt(-shift);
    q = numerator / scaled;
    rem = numerator % scaled;
  }
  return rounded(sign, q, -shift, rem !== 0n);
}

// The 64-bit float nearest sign * digits * 10^e10, digits a positive bigint.
function floatOfDecimal(sign, digits, e10) {
  if (digits === 0n) return { sign, mant: 0n, exp: 0 };
  if (e10 >= 0) return floatOfRational(sign, digits * 10n ** BigInt(e10), 1n);
  return floatOfRational(sign, digits, 10n ** BigInt(-e10));
}

// A RegoNumber as OPA's NumberToFloat reads it: big.Float SetString at the default precision.
function floatOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return { sign: n.text.startsWith('-') ? -1 : 1, mant: 0n, exp: 0 };
  return floatOfDecimal(d.sign, BigInt(d.digits), Number(d.exp) - d.digits.length);
}

function addFloats(a, b) {
  if (a.mant === 0n && b.mant === 0n) return { sign: a.sign === b.sign ? a.sign : 1, mant: 0n, exp: 0 };
  if (a.mant === 0n) return b;
  if (b.mant === 0n) return a;
  const diff = a.exp - b.exp;
  if (diff > 200) return a;
  if (diff < -200) return b;
  const exp = Math.min(a.exp, b.exp);
  const sum = BigInt(a.sign) * (a.mant << BigInt(a.exp - exp))
    + BigInt(b.sign) * (b.mant << BigInt(b.exp - exp));
  if (sum === 0n) return { sign: 1, mant: 0n, exp: 0 };
  return rounded(sum < 0n ? -1 : 1, sum < 0n ? -sum : sum, exp);
}

const mulFloats = (a, b) => (a.mant === 0n || b.mant === 0n
  ? { sign: a.sign * b.sign, mant: 0n, exp: 0 }
  : rounded(a.sign * b.sign, a.mant * b.mant, a.exp + b.exp));

function divFloats(a, b) {
  if (a.mant === 0n) return { sign: a.sign * b.sign, mant: 0n, exp: 0 };
  const scaled = a.mant << 80n;
  return rounded(a.sign * b.sign, scaled / b.mant, a.exp - b.exp - 80, scaled % b.mant !== 0n);
}

const isIntFloat = (f) => f.mant === 0n || f.exp >= 0
  || (f.exp > -64 && (f.mant & ((1n << BigInt(-f.exp)) - 1n)) === 0n);

function intText(f) {
  if (f.mant === 0n) return f.sign < 0 ? '-0' : '0';
  const digits = f.exp >= 0 ? (f.mant << BigInt(f.exp)).toString() : (f.mant >> BigInt(-f.exp)).toString();
  return f.sign < 0 ? `-${digits}` : digits;
}

// -1, 0 or 1 as the positive float f is below, equal to or above 10^k.
function comparePow10(f, k) {
  let left = f.mant;
  let right = 5n ** BigInt(Math.abs(k));
  if (k >= 0) {
    if (f.exp >= k) left <<= BigInt(f.exp - k);
    else right <<= BigInt(k - f.exp);
  } else if (f.exp >= k) {
    left = f.mant * right << BigInt(f.exp - k);
    right = 1n;
  } else {
    left = f.mant * right;
    right = 1n << BigInt(k - f.exp);
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

// floor(value / 10^t) and the remainder over its denominator, for the positive float f.
function scaledFloor(f, t) {
  let numerator = f.mant;
  let denominator = 1n;
  if (t >= 0) denominator = 5n ** BigInt(t);
  else numerator *= 5n ** BigInt(-t);
  const shift = f.exp - t;
  if (shift >= 0) numerator <<= BigInt(shift);
  else denominator <<= BigInt(-shift);
  return { floor: numerator / denominator, rem: numerator % denominator, denominator };
}

// -1, 0 or 1 as the decimal d * 10^t is below, equal to or above mant * 2^exp (all positive).
function compareDecimal(d, t, mant, exp) {
  let left = d;
  let right = mant;
  if (t >= 0) left *= 5n ** BigInt(t);
  else right *= 5n ** BigInt(-t);
  const shift = t - exp;
  if (shift >= 0) left <<= BigInt(shift);
  else right <<= BigInt(-shift);
  return left < right ? -1 : left > right ? 1 : 0;
}

// The shortest decimal digits in Go's roundShortest interval for f, [f - 1/2 ulp, f + 1/2 ulp] with the
// ulp of the 64-bit precision (so the interval is symmetric even at a power of two), its ends included
// only when f's mantissa is even; the closest such decimal, and the decimal exponent of its first digit.
function shortestDigits(f) {
  let exp10 = Math.floor((f.exp + 63) * Math.log10(2));
  while (comparePow10(f, exp10) < 0) exp10 -= 1;
  while (comparePow10(f, exp10 + 1) >= 0) exp10 += 1;
  const inclusive = (f.mant & 1n) === 0n;
  for (let n = 1; n <= 25; n += 1) {
    const t = exp10 - n + 1;
    const { floor, rem, denominator } = scaledFloor(f, t);
    let best = null;
    for (let d = floor - 1n; d <= floor + 2n; d += 1n) {
      if (d <= 0n) continue;
      const low = compareDecimal(d, t, 2n * f.mant - 1n, f.exp - 1);
      const high = compareDecimal(d, t, 2n * f.mant + 1n, f.exp - 1);
      if (low < 0 || high > 0 || (!inclusive && (low === 0 || high === 0))) continue;
      const dist = d * denominator - (floor * denominator + rem);
      const score = dist < 0n ? -dist : dist;
      const even = (d & 1n) === 0n;
      if (best === null || score < best.score || (score === best.score && even && !best.even)) {
        best = { d, score, even };
      }
    }
    if (best !== null) {
      let digits = best.d.toString();
      let e = exp10;
      if (digits.length > n) {
        digits = digits.slice(0, n);
        e += 1;
      }
      return { digits: digits.replace(/0+$/, '') || '0', exp10: e };
    }
  }
  return { digits: '1', exp10 };
}

// Go's FloatToNumber: Text('f', -1) for an integer value, Text('g', -1) otherwise. Both write the shortest
// digits that round back to f; 'f' only fixes the notation, so a large integer float prints those digits
// padded with zeros, not its exact integer expansion.
function floatText(f) {
  if (f.mant === 0n) return intText(f);
  const { digits, exp10 } = shortestDigits(f);
  const sign = f.sign < 0 ? '-' : '';
  if (!isIntFloat(f) && (exp10 < -4 || exp10 >= 6)) {
    const rest = digits.length > 1 ? `.${digits.slice(1)}` : '';
    const e = `${exp10 < 0 ? '-' : '+'}${String(Math.abs(exp10)).padStart(2, '0')}`;
    return `${sign}${digits[0]}${rest}e${e}`;
  }
  const point = exp10 + 1;
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

const floatNumber = (f) => num(floatText(f));

// The exact integer value of n as a bigint, or null when n is not an integer.
function intOf(n) {
  if (!isInteger(n)) return null;
  const d = decimalOf(n);
  if (d.sign === 0) return 0n;
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** (d.exp - BigInt(d.digits.length));
}

// An int32 written as a plain integer, as OPA's smallInt reads it, or null.
function smallInt(n) {
  if (!/^-?[0-9]+$/.test(n.text)) return null;
  const v = BigInt(n.text);
  return v >= -2147483648n && v <= 2147483647n ? v : null;
}

function exactOrFloat(a, b, exact, float) {
  const x = intOf(a);
  const y = intOf(b);
  if (x !== null && y !== null) return num(exact(x, y));
  return floatNumber(float(floatOf(a), floatOf(b)));
}

/** add(a, b): the RegoNumber a + b. */
export function add(a, b) {
  return exactOrFloat(a, b, (x, y) => x + y, addFloats);
}

/** subtract(a, b): the RegoNumber a - b. */
export function subtract(a, b) {
  return exactOrFloat(a, b, (x, y) => x - y,
    (x, y) => addFloats(x, { ...y, sign: -y.sign }));
}

/** multiply(a, b): the RegoNumber a * b. */
export function multiply(a, b) {
  return exactOrFloat(a, b, (x, y) => x * y, mulFloats);
}

/** divide(a, b): the RegoNumber a / b; throws div's errors. */
export function divide(a, b) {
  const x = smallInt(a);
  const y = smallInt(b);
  if (x !== null && y !== null) {
    if (y === 0n) throw builtinError('div', 'divide by zero');
    if (x !== 0n && x % y === 0n) return num(x / y);
  }
  const divisor = floatOf(b);
  if (divisor.mant === 0n) throw builtinError('div', 'divide by zero');
  return floatNumber(divFloats(floatOf(a), divisor));
}

function remainder(a, b) {
  const x = intOf(a);
  const y = intOf(b);
  if (x === null || y === null) throw builtinError('rem', 'modulo on floating-point number');
  if (y === 0n) throw builtinError('rem', 'modulo by zero');
  return num(x % y);
}

const numbers = (name, a, b) => [operandOf(name, 1, a, 'number'), operandOf(name, 2, b, 'number')];

defineBuiltin('plus', { fn: ([a, b]) => add(...numbers('plus', a, b)) });
defineBuiltin('mul', { fn: ([a, b]) => multiply(...numbers('mul', a, b)) });
defineBuiltin('div', { fn: ([a, b]) => divide(...numbers('div', a, b)) });
defineBuiltin('rem', { fn: ([a, b]) => remainder(...numbers('rem', a, b)) });
defineBuiltin('minus', {
  fn: ([a, b]) => {
    if (isNumber(a) && isNumber(b)) return subtract(a, b);
    if (isSet(a) && isSet(b)) return setOf(a.values().filter((v) => !b.has(v)));
    if (!isNumber(a) && !isSet(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
    if (isNumber(b)) throw operandTypeError('minus', 2, b, 'set');
    throw operandTypeError('minus', 2, b, 'number');
  },
});
