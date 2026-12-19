// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's four (topdown/builtins.go) read the operand as a big.Float of 64 bits of precision, as the arithmetic
// does, so a number past 64 bits of mantissa is rounded before it is answered: abs of a 30-digit integer
// keeps about 19 significant digits. abs answers that float's magnitude, printed as FloatToNumber writes a
// float ('f' for an integer value); a fractional operand's magnitude is exact, in Go's 'g' form. ceil, floor
// and round answer the integer the float
// rounds to (round half away from zero), printed with every digit. A non-number operand is the
// eval_type_error `<name>: operand 1 must be number but got <type>`.

import { operandOf } from '../core/operands.js';
import { decimalOf, isInteger, num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';

const PREC = 64n;

// A 64-bit binary float as {sign, m, e}: value = sign * m * 2^e, m a 64-bit integer (0 for zero).
function parseFloat64(text) {
  const { sign, digits, exp } = decimalOf(num(text));
  if (sign === 0) return { sign: 1, m: 0n, e: 0 };
  const exponent = Number(exp) - digits.length;
  let numerator = BigInt(digits);
  let denominator = 1n;
  if (exponent >= 0) numerator *= 10n ** BigInt(exponent);
  else denominator = 10n ** BigInt(-exponent);
  // E = floor(log2(value)); start from the bit lengths and adjust by one comparison.
  let e2 = BigInt(numerator.toString(2).length - denominator.toString(2).length);
  const below = e2 >= 0n ? numerator < denominator << e2 : numerator << -e2 < denominator;
  if (below) e2 -= 1n;
  // m = round(value / 2^(E-63)), to nearest, ties to even.
  const shift = PREC - 1n - e2;
  const scaledNum = shift >= 0n ? numerator << shift : numerator;
  const scaledDen = shift >= 0n ? denominator : denominator << -shift;
  let m = scaledNum / scaledDen;
  const twice = (scaledNum % scaledDen) * 2n;
  if (twice > scaledDen || (twice === scaledDen && m % 2n === 1n)) m += 1n;
  let e = Number(e2 - (PREC - 1n));
  if (m === 1n << PREC) {
    m >>= 1n;
    e += 1;
  }
  return { sign, m, e };
}

// The exact decimal digits of m * 2^e as {digits, exponent}: value = digits * 10^exponent, no trailing zeros.
function exactDecimal(m, e) {
  let digits;
  let exponent;
  if (e >= 0) {
    digits = (m << BigInt(e)).toString();
    exponent = 0;
  } else {
    digits = (m * 5n ** BigInt(-e)).toString();
    exponent = e;
  }
  const trimmed = digits.replace(/0+$/, '');
  exponent += digits.length - trimmed.length;
  return { digits: trimmed, exponent };
}

// `digits * 10^exponent` rounded to `prec` significant digits, ties to even, as the same shape.
function roundedDecimal(digits, exponent, prec) {
  if (digits.length <= prec) return { digits, exponent };
  let kept = BigInt(digits.slice(0, prec));
  const rest = digits.slice(prec);
  const half = `5${'0'.repeat(rest.length - 1)}`;
  if (rest > half || (rest === half && kept % 2n === 1n)) kept += 1n;
  let out = kept.toString();
  let exp = exponent + digits.length - prec;
  if (out.length > prec) {
    out = out.slice(0, prec);
    exp += 1;
  }
  const trimmed = out.replace(/0+$/, '') || '0';
  return { digits: trimmed, exponent: exp + out.length - trimmed.length };
}

// Whether the decimal `digits * 10^exponent` reads back as the float {m, e}.
function readsBack(digits, exponent, m, e) {
  const text = exponent >= 0 ? digits + '0'.repeat(exponent) : `${digits}e${exponent}`;
  const back = parseFloat64(text);
  return back.m === m && back.e === e;
}

// The shortest decimal that reads back as the float, as {digits, exponent}.
function shortestDecimal(m, e) {
  const exact = exactDecimal(m, e);
  for (let prec = 1; prec <= 25; prec += 1) {
    const candidate = roundedDecimal(exact.digits, exact.exponent, prec);
    if (readsBack(candidate.digits, candidate.exponent, m, e)) return candidate;
  }
  return exact;
}

// digits * 10^exponent in 'f' form (no exponent).
function fText(digits, exponent) {
  if (exponent >= 0) return digits + '0'.repeat(exponent);
  const point = digits.length + exponent;
  if (point > 0) return `${digits.slice(0, point)}.${digits.slice(point)}`;
  return `0.${'0'.repeat(-point)}${digits}`;
}

// digits * 10^exponent in Go's shortest 'g' form.
function gText(digits, exponent) {
  const exp = exponent + digits.length - 1;
  if (exp < -4 || exp >= 6) {
    const mantissa = digits.length === 1 ? digits : `${digits[0]}.${digits.slice(1)}`;
    return `${mantissa}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  }
  return fText(digits, exponent);
}

function absText(value, f) {
  if (f.m === 0n) return '0';
  if (isInteger(value)) {
    const { digits, exponent } = shortestDecimal(f.m, f.e);
    return fText(digits, exponent);
  }
  const { digits, exp } = decimalOf(value);
  return gText(digits, Number(exp) - digits.length);
}

// The integer the float rounds to: mode 'ceil', 'floor' or 'round' (half away from zero), as a bigint.
function roundedInt({ sign, m, e }, mode) {
  if (m === 0n) return 0n;
  if (e >= 0) return BigInt(sign) * (m << BigInt(e));
  const shift = BigInt(-e);
  const whole = m >> shift;
  const rest = m - (whole << shift);
  const half = 1n << (shift - 1n);
  let magnitude = whole;
  if (mode === 'ceil' && sign > 0 && rest > 0n) magnitude += 1n;
  if (mode === 'floor' && sign < 0 && rest > 0n) magnitude += 1n;
  if (mode === 'round' && rest >= half) magnitude += 1n;
  return BigInt(sign) * magnitude;
}

function apply(name, [value], mode) {
  operandOf(name, 1, value, 'number');
  const f = parseFloat64(value.text);
  return num(mode === 'abs' ? absText(value, f) : roundedInt(f, mode));
}

defineBuiltin('abs', { fn: (args) => apply('abs', args, 'abs') });
defineBuiltin('ceil', { fn: (args) => apply('ceil', args, 'ceil') });
defineBuiltin('floor', { fn: (args) => apply('floor', args, 'floor') });
defineBuiltin('round', { fn: (args) => apply('round', args, 'round') });
