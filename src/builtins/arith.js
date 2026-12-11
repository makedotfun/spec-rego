// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the
// text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA's arithmetic (topdown/arithmetic.go) runs in the narrowest representation that holds the operands
// exactly: small ints, then big integers, then big.Float. A big.Float made by SetString from a zero Float
// carries a 64-bit mantissa, and an operation on two of them rounds its exact result to 64 bits, to nearest,
// ties to even. So a non-integer result here is that 64-bit binary float, printed as Go's Float.Text does:
// 'f' when it is an integer, else 'g' with the smallest count of decimal digits that reads back to the same
// float. Division is exact only when a small-int divisor divides a nonzero small-int dividend; every other
// quotient is a float quotient, zero dividend included (its sign stands: 0 / -1 is -0). Remainder exists
// only on integers, with the dividend's sign. Minus is also set difference; its operand errors follow
// builtinMinus: a first operand neither number nor set refuses both types, then the second must match.

import { decimalOf, num, toBigInt } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, setOf } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

// L005-eval answers these five names inside the evaluator as a stopgap until this leaf lands, and that
// stopgap leaves set difference undefined. Retiring the names routes calls to the table entries below,
// as L015-compare does for its six.
for (const name of ['plus', 'minus', 'mul', 'div', 'rem']) SIMPLE_BUILTINS.delete(name);

const PREC = 64n;

// The exact rational of a RegoNumber as [numerator, denominator], denominator positive.
function rationalOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return [0n, 1n];
  const digits = BigInt(d.digits);
  const scale = d.exp - BigInt(d.digits.length);
  const signed = BigInt(d.sign) * digits;
  return scale >= 0n ? [signed * 10n ** scale, 1n] : [signed, 10n ** -scale];
}

function bitLength(x) {
  return BigInt(x.toString(2).length);
}

// Round the positive rational p/q to a PREC-bit mantissa: [mantissa, exp] with value mantissa * 2^exp,
// mantissa of PREC bits, to nearest, ties to even.
function roundBinary(p, q) {
  const e = bitLength(p) - bitLength(q);
  const scaled = (shift) => (shift >= 0n ? [p << shift, q] : [p, q << -shift]);
  let shift = PREC - 1n - e;
  let [numr, den] = scaled(shift);
  if (numr < den << (PREC - 1n)) {
    shift += 1n;
    [numr, den] = scaled(shift);
  } else if (numr >= den << PREC) {
    shift -= 1n;
    [numr, den] = scaled(shift);
  }
  let m = numr / den;
  const rest = numr % den;
  const twice = rest * 2n;
  if (twice > den || (twice === den && m % 2n === 1n)) m += 1n;
  if (m === 1n << PREC) {
    m >>= 1n;
    shift -= 1n;
  }
  return [m, -shift];
}

// A 64-bit binary float as {sign, mantissa, exp}: value sign * mantissa * 2^exp. Zero keeps its sign.
function floatOfRational(p, q, zeroSign = 1) {
  if (p === 0n) return { sign: zeroSign, mantissa: 0n, exp: 0n };
  const sign = p < 0n ? -1 : 1;
  const [mantissa, exp] = roundBinary(p < 0n ? -p : p, q);
  return { sign, mantissa, exp };
}

function floatOf(n) {
  const [p, q] = rationalOf(n);
  return floatOfRational(p, q, n.text.startsWith('-') ? -1 : 1);
}

// The exact rational of a binary float.
function rationalOfFloat(f) {
  if (f.mantissa === 0n) return [0n, 1n];
  const m = BigInt(f.sign) * f.mantissa;
  return f.exp >= 0n ? [m << f.exp, 1n] : [m, 1n << -f.exp];
}

function combine(a, b, op) {
  const [p1, q1] = rationalOfFloat(a);
  const [p2, q2] = rationalOfFloat(b);
  if (op === 'add') return floatOfRational(p1 * q2 + p2 * q1, q1 * q2, a.sign);
  if (op === 'sub') return floatOfRational(p1 * q2 - p2 * q1, q1 * q2, a.sign);
  if (op === 'mul') return floatOfRational(p1 * p2, q1 * q2, a.sign * b.sign);
  return floatOfRational(p1 * q2, q1 * p2, a.sign * b.sign);
}

// The shortest decimal digits that read back (rounded to PREC bits) to this float, Go's Text('g', -1):
// {digits, dp} with value 0.digits * 10^dp, digits without trailing zeros.
function shortestDecimal(f) {
  const [p, q] = rationalOfFloat({ sign: 1, mantissa: f.mantissa, exp: f.exp });
  for (let nd = 1; nd <= 25; nd++) {
    let dp = Math.floor((Number(bitLength(p)) - Number(bitLength(q))) * Math.log10(2)) + 1;
    const cmpPow10 = (k) => {
      if (k >= 0) return p < q * 10n ** BigInt(k) ? -1 : p === q * 10n ** BigInt(k) ? 0 : 1;
      return p * 10n ** BigInt(-k) < q ? -1 : p * 10n ** BigInt(-k) === q ? 0 : 1;
    };
    while (cmpPow10(dp) >= 0) dp++;
    while (cmpPow10(dp - 1) < 0) dp--;
    const scaleExp = nd - dp;
    const [sn, sd] = scaleExp >= 0 ? [p * 10n ** BigInt(scaleExp), q] : [p, q * 10n ** BigInt(-scaleExp)];
    const floor = sn / sd;
    let best = null;
    for (const c of [floor, floor + 1n].filter((v) => v > 0n)) {
      const back = scaleExp >= 0
        ? floatOfRational(c, 10n ** BigInt(scaleExp))
        : floatOfRational(c * 10n ** BigInt(-scaleExp), 1n);
      if (back.mantissa !== f.mantissa || back.exp !== f.exp) continue;
      const dist = c * sd > sn ? c * sd - sn : sn - c * sd;
      if (best === null || dist < best.dist || (dist === best.dist && c % 2n === 0n)) best = { c, dist };
    }
    if (best !== null) {
      let digits = best.c.toString();
      let point = dp;
      if (digits.length > nd) {
        digits = digits.slice(0, nd);
        point += 1;
      }
      return { digits: digits.replace(/0+$/, '') || '0', dp: point };
    }
  }
  throw new Error('no shortest decimal');
}

function formatFloat(f) {
  if (f.mantissa === 0n) return f.sign < 0 ? '-0' : '0';
  const sign = f.sign < 0 ? '-' : '';
  if (f.exp >= 0n) return sign + (f.mantissa << f.exp).toString();
  const { digits, dp } = shortestDecimal(f);
  const exp = dp - 1;
  if (exp < -4 || exp >= Math.max(digits.length, 21)) {
    const mant = digits.length === 1 ? digits : `${digits[0]}.${digits.slice(1)}`;
    return `${sign}${mant}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  }
  if (dp <= 0) return `${sign}0.${'0'.repeat(-dp)}${digits}`;
  if (dp >= digits.length) return sign + digits + '0'.repeat(dp - digits.length);
  return `${sign}${digits.slice(0, dp)}.${digits.slice(dp)}`;
}

function floatResult(a, b, op) {
  return num(formatFloat(combine(floatOf(a), floatOf(b), op)));
}

function intResult(a, b, op) {
  const x = toBigInt(a);
  const y = toBigInt(b);
  if (x === null || y === null) return null;
  if (op === 'add') return num(x + y);
  if (op === 'sub') return num(x - y);
  return num(x * y);
}

/** The RegoNumber a + b. */
export function add(a, b) {
  return intResult(a, b, 'add') ?? floatResult(a, b, 'add');
}

/** The RegoNumber a - b. */
export function subtract(a, b) {
  return intResult(a, b, 'sub') ?? floatResult(a, b, 'sub');
}

/** The RegoNumber a * b. */
export function multiply(a, b) {
  return intResult(a, b, 'mul') ?? floatResult(a, b, 'mul');
}

/** The RegoNumber a / b; throws div's errors. */
export function divide(a, b) {
  const x = toBigInt(a);
  const y = toBigInt(b);
  const small = (v) => v !== null && v >= -(2n ** 31n) && v <= 2n ** 31n - 1n;
  if (small(x) && small(y)) {
    if (y === 0n) throw builtinError('div', 'divide by zero');
    if (x !== 0n && x % y === 0n) return num(x / y);
  }
  if (decimalOf(b).sign === 0) throw builtinError('div', 'divide by zero');
  return floatResult(a, b, 'div');
}

function numbers(name, args) {
  operandOf(name, 1, args[0], 'number');
  operandOf(name, 2, args[1], 'number');
  return args;
}

defineBuiltin('plus', { fn: (args) => add(...numbers('plus', args)) });
defineBuiltin('mul', { fn: (args) => multiply(...numbers('mul', args)) });
defineBuiltin('div', { fn: (args) => divide(...numbers('div', args)) });

defineBuiltin('rem', {
  fn: (args) => {
    const [a, b] = numbers('rem', args);
    const x = toBigInt(a);
    const y = toBigInt(b);
    if (x === null || y === null) throw builtinError('rem', 'modulo on floating-point number');
    if (y === 0n) throw builtinError('rem', 'modulo by zero');
    return num(x % y);
  },
});

defineBuiltin('minus', {
  fn: ([a, b]) => {
    if (isNumber(a) && isNumber(b)) return subtract(a, b);
    if (isSet(a) && isSet(b)) return setOf([...a].filter((v) => !b.has(v)));
    if (!isNumber(a) && !isSet(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
    throw operandTypeError('minus', 2, b, isNumber(a) ? 'number' : 'set');
  },
});
