// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the
// text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA's arithmetic (topdown/arithmetic.go over math/big) is not one rule but three, all probed against OPA v1.23.0
// (the binary's results, not the docs):
//
//   plus, minus, mul: when both operands are integers the result is the exact integer, printed whole however many
//     digits it has (123456789012345678901234567890 * 1 keeps all 30 digits, 1e100 * 1e100 prints 1 followed by
//     200 zeros). Otherwise both operands are first rounded to the nearest 64-bit float (ties to even), the
//     operation runs in 64-bit precision, and the result prints as its shortest round-tripping decimal: that is why
//     0.1 + 0.02 is 0.120000000000000000004 (the sum of the two rounded operands is one ulp above 0.12) while
//     0.1 + 0.2 is 0.3, and why 123456789012345678901234567890.5 + 0.5 is only 20 digits (the operands are not
//     integers, so the float path runs even though the exact sum is an integer).
//   div: always the float path (operands rounded first, then the quotient rounded): 1 / 1e30 is
//     9.9999999999999999995e-31, 1e-30 / 3 is 3.3333333333333333335e-31, and even an exact integer quotient rounds
//     (123456789012345678901234567890 / 1 is 123456789012345678900000000000). A zero divisor is
//     `div: divide by zero`.
//   rem: exact truncated integer remainder (sign of the dividend: -7 % 3 is -1). A non-integer operand is
//     `modulo on floating-point number`, checked before a zero divisor (`modulo by zero`).
//
// The text of a computed number is Go's shortest float text, formatted as OPA prints it: an integer-valued result
// is written out in full (never scientific), otherwise scientific when the decimal exponent is below -4 or at
// least 6 (exponent signed, at least two digits: 1e-05, 1.0000000000001e+06), else plain decimal (0.0001,
// 123456.789). A literal keeps its own text; only computed numbers go through this.
//
// minus on two sets is set difference ({1, 2, 3, 4} - {1, 3} is {2, 4}); which of number/set the first operand is
// decides what the second must be ("operand 2 must be set but got number", "operand 2 must be number but got set").
// Unary minus needs nothing of its own: the parser writes it as minus(0, <ref>).
//
// L005-eval answers these five names inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap
// until this leaf lands, and that stopgap returns undefined for set difference, errors on any non-integer rem, and
// rounds division to 30 digits. Registering the table entries alone would never be reached, so this module also
// retires the five names from SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output argument,
// strict errors and all) calls the functions below, which is the form DESIGN.md "Builtins" gives a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { InternalError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { decimalOf, isInteger, num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { isSet, setOf } from '../core/value.js';

const NAMES = ['plus', 'minus', 'mul', 'div', 'rem'];
for (const name of NAMES) SIMPLE_BUILTINS.delete(name);

// An exact rational as { num: BigInt, den: BigInt > 0 }.
function ratOf(n) {
  const { sign, digits, exp } = decimalOf(n);
  if (sign === 0) return { num: 0n, den: 1n };
  const d = BigInt(digits);
  const shift = exp - BigInt(digits.length);
  if (shift >= 0n) return { num: BigInt(sign) * d * 10n ** shift, den: 1n };
  return { num: BigInt(sign) * d, den: 10n ** -shift };
}

const bitLen = (n) => n.toString(2).length;

// Round an exact rational to the nearest 64-bit float (ties to even), as { sign, mant, exp } with
// value = sign * mant * 2^exp and mant a 64-bit bigint (0 for zero).
function roundToFloat64(num, den) {
  if (num === 0n) return { sign: 0, mant: 0n, exp: 0 };
  const sign = num < 0n ? -1 : 1;
  const p = num < 0n ? -num : num;
  let e = bitLen(p) - bitLen(den);
  const cmpPow2 = (ee) => {
    if (ee >= 0) {
      const t = den << BigInt(ee);
      return p > t ? 1 : p < t ? -1 : 0;
    }
    const t = p << BigInt(-ee);
    return t > den ? 1 : t < den ? -1 : 0;
  };
  while (cmpPow2(e) < 0) e -= 1;
  while (cmpPow2(e + 1) >= 0) e += 1;
  const sh = 63 - e;
  let n;
  let d;
  if (sh >= 0) { n = p << BigInt(sh); d = den; } else { n = p; d = den << BigInt(-sh); }
  let mant = n / d;
  const r = n % d;
  if (r * 2n > d || (r * 2n === d && mant % 2n === 1n)) mant += 1n;
  if (mant === 1n << 64n) { mant = 1n << 63n; e += 1; }
  return { sign, mant, exp: e - 63 };
}

// A 64-bit float as the exact rational it is.
function floatToRat(f) {
  if (f.mant === 0n) return { num: 0n, den: 1n };
  if (f.exp >= 0) return { num: BigInt(f.sign) * f.mant * 2n ** BigInt(f.exp), den: 1n };
  return { num: BigInt(f.sign) * f.mant, den: 2n ** BigInt(-f.exp) };
}

function addRat(a, b) {
  return { num: a.num * b.den + b.num * a.den, den: a.den * b.den };
}

function subRat(a, b) {
  return { num: a.num * b.den - b.num * a.den, den: a.den * b.den };
}

function mulRat(a, b) {
  return { num: a.num * b.num, den: a.den * b.den };
}

function divRat(a, b) {
  const n = a.num * b.den;
  const d = a.den * b.num;
  return d < 0n ? { num: -n, den: -d } : { num: n, den: d };
}

// |digs * 10^kk - v| as { num, den } (both >= 0), v the rational vnum/vden.
function diffFromDecimal(digs, kk, vnum, vden) {
  if (kk >= 0) {
    const cnum = digs * 10n ** BigInt(kk);
    return { num: cnum * vden >= vnum ? cnum * vden - vnum : vnum - cnum * vden, den: vden };
  }
  const cden = 10n ** BigInt(-kk);
  return {
    num: digs * vden >= vnum * cden ? digs * vden - vnum * cden : vnum * cden - digs * vden,
    den: cden * vden,
  };
}

// The closer of d0 and d0 + 1 (as n-digit decimals at scale k) to v, an exact tie going to the even one,
// as { diffNum, diffDen, digs, kk }.
function closerDecimal(d0, n, k, vnum, vden) {
  let best = null;
  for (const d of [d0, d0 + 1n]) {
    if (d <= 0n) continue;
    let digs;
    let kk;
    if (d === 10n ** BigInt(n)) { digs = 10n ** BigInt(n - 1); kk = k + 1; }
    else { digs = d; kk = k; }
    const { num, den } = diffFromDecimal(digs, kk, vnum, vden);
    if (best === null) { best = { diffNum: num, diffDen: den, digs, kk }; continue; }
    const cmp = num * best.diffDen - best.diffNum * den;
    if (cmp < 0n || (cmp === 0n && digs % 2n === 0n)) best = { diffNum: num, diffDen: den, digs, kk };
  }
  return best;
}

// The shortest decimal of the float `f` (mant > 0): { digits, exp10 } with value = digits * 10^(exp10 - n + 1),
// n the digit count. Among the decimals of a length, the closest to the float wins, an exact tie going to the
// even last digit; a length is taken when its decimal parses back to this float.
function shortestDecimal(f) {
  const { mant, exp } = f;
  let vnum;
  let vden;
  if (exp >= 0) { vnum = mant * 2n ** BigInt(exp); vden = 1n; }
  else { vnum = mant; vden = 2n ** BigInt(-exp); }
  let exp10 = Math.floor(Math.log10(Number(mant)) + exp * Math.log10(2));
  const cmpPow10 = (k) => {
    if (k >= 0) {
      const t = vden * 10n ** BigInt(k);
      return vnum > t ? 1 : vnum < t ? -1 : 0;
    }
    const t = vnum * 10n ** BigInt(-k);
    return t > vden ? 1 : t < vden ? -1 : 0;
  };
  while (cmpPow10(exp10) < 0) exp10 -= 1;
  while (cmpPow10(exp10 + 1) >= 0) exp10 += 1;
  const halfNum = exp - 1 >= 0 ? 2n ** BigInt(exp - 1) : 1n;
  const halfDen = exp - 1 >= 0 ? 1n : 2n ** BigInt(1 - exp);
  for (let n = 1; n <= 25; n += 1) {
    const k = exp10 - n + 1;
    let d0;
    if (k >= 0) d0 = vnum / (vden * 10n ** BigInt(k));
    else d0 = (vnum * 10n ** BigInt(-k)) / vden;
    const best = closerDecimal(d0, n, k, vnum, vden);
    if (best !== null) {
      const cmpHalf = best.diffNum * halfDen - halfNum * best.diffDen;
      if (cmpHalf < 0n || (cmpHalf === 0n && mant % 2n === 0n)) {
        return { digits: best.digs.toString(), exp10: exp10 + (best.kk - k) };
      }
    }
  }
  throw new InternalError('no shortest decimal for float');
}

// The text of a 64-bit float as OPA prints it.
function formatFloat(f) {
  if (f.mant === 0n) return '0';
  const { digits, exp10 } = shortestDecimal(f);
  const neg = f.sign < 0 ? '-' : '';
  const n = digits.length;
  if (exp10 >= n - 1) return neg + digits + '0'.repeat(exp10 - n + 1);
  if (exp10 < -4 || exp10 >= 6) {
    const e = Math.abs(exp10);
    return `${neg}${digits[0]}${n > 1 ? `.${digits.slice(1)}` : ''}e${exp10 < 0 ? '-' : '+'}${String(e).padStart(2, '0')}`;
  }
  if (exp10 >= 0) return `${neg}${digits.slice(0, exp10 + 1)}.${digits.slice(exp10 + 1)}`;
  return `${neg}0.${'0'.repeat(-exp10 - 1)}${digits}`;
}

// The float path: both operands rounded to 64-bit floats first, the operation in 64-bit precision.
function floatOp(op, a, b) {
  const ra = floatToRat(roundToFloat64(ratOf(a).num, ratOf(a).den));
  const rb = floatToRat(roundToFloat64(ratOf(b).num, ratOf(b).den));
  const r = op === 'plus' ? addRat(ra, rb) : op === 'minus' ? subRat(ra, rb) : op === 'mul' ? mulRat(ra, rb) : divRat(ra, rb);
  return num(formatFloat(roundToFloat64(r.num, r.den)));
}

function isZero(n) {
  return decimalOf(n).sign === 0;
}

// add(a, b): the RegoNumber a + b.
export function add(a, b) {
  operandOf('plus', 1, a, 'number');
  operandOf('plus', 2, b, 'number');
  if (isInteger(a) && isInteger(b)) return num(ratOf(a).num + ratOf(b).num);
  return floatOp('plus', a, b);
}

// subtract(a, b): the RegoNumber a - b, or the set a without the elements of the set b.
export function subtract(a, b) {
  if (isSet(a)) {
    operandOf('minus', 2, b, 'set');
    return setOf([...a].filter((el) => !b.has(el)));
  }
  operandOf('minus', 1, a, 'number', 'set');
  operandOf('minus', 2, b, 'number');
  if (isInteger(a) && isInteger(b)) return num(ratOf(a).num - ratOf(b).num);
  return floatOp('minus', a, b);
}

// multiply(a, b): the RegoNumber a * b.
export function multiply(a, b) {
  operandOf('mul', 1, a, 'number');
  operandOf('mul', 2, b, 'number');
  if (isInteger(a) && isInteger(b)) return num(ratOf(a).num * ratOf(b).num);
  return floatOp('mul', a, b);
}

// divide(a, b): the RegoNumber a / b; throws div's errors.
export function divide(a, b) {
  operandOf('div', 1, a, 'number');
  operandOf('div', 2, b, 'number');
  if (isZero(b)) throw builtinError('div', 'divide by zero');
  return floatOp('div', a, b);
}

// The truncated integer remainder a % b; throws rem's errors (a non-integer before a zero divisor).
function rem(a, b) {
  operandOf('rem', 1, a, 'number');
  operandOf('rem', 2, b, 'number');
  if (!isInteger(a) || !isInteger(b)) throw builtinError('rem', 'modulo on floating-point number');
  const y = ratOf(b).num;
  if (y === 0n) throw builtinError('rem', 'modulo by zero');
  return num(ratOf(a).num % y);
}

defineBuiltin('plus', { fn: ([a, b]) => add(a, b) });
defineBuiltin('minus', { fn: ([a, b]) => subtract(a, b) });
defineBuiltin('mul', { fn: ([a, b]) => multiply(a, b) });
defineBuiltin('div', { fn: ([a, b]) => divide(a, b) });
defineBuiltin('rem', { fn: ([a, b]) => rem(a, b) });
