// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// Both read a resource string: an amount, then a unit suffix. Surrounding double quotes are
// stripped, and a space anywhere is `spaces not allowed in resource strings`. The amount is a
// decimal number (sign, digits, a point, an exponent; underscores between digits) or a fraction
// `a/b`; the first letter starts the unit, except an `e`/`E` that begins an exponent, so `10e`
// is ten exa while `1e3K` is a thousand kilo. No amount is `no amount provided` (bytes: `no byte
// amount provided`), an amount that is not a number is `could not parse amount to a number`
// (likewise with `byte`), and an unrecognised suffix is `unknown unit: "<unit>"`. A non-string
// operand is the usual operand type error.
//
// units.parse takes the decimal suffixes m (milli), K, M, G, T, P, E and the binary suffixes
// Ki, Mi, Gi, Ti, Pi, Ei; `m` and `M` are case-sensitive (milli against mega), every other
// suffix is case-insensitive. units.parse_bytes takes the same decimal and binary suffixes
// with `m` as mega, an optional trailing `b`/`B` on any of them (a bare `b` is one byte), all
// case-insensitive, and truncates the result toward zero to an integer number of bytes.
//
// The multiplication is exact: a decimal amount times a decimal or binary suffix is a
// terminating decimal, written as an integer with no decimal places when it is one, else in
// plain decimal or, below 1e-4 or from 1e6 up, in exponent form (`1e-05`, `1.23456789e+06`).
// So `500m`, `0.0005K` and `0.0000005M` are each exactly 0.5, and `1.1Ki` is 1126.4 while
// `1.1KiB` truncates to 1126. A fraction amount whose result does not terminate (a third of a
// kilo) is rounded through L038-arith's division. A result whose magnitude reaches 2^100000,
// or falls below 2^-100001, is `exponent too large`, however it is spelled: `1e999999`,
// `1e-999999`, a 40000-digit integer, `10e10000000EiB`. Zero is exempt, and a long mantissa
// whose value stays in range (`1.000...`, `1e30000`, `1e-30000`) is accepted.

import { decimalOf, num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { divide } from './arith.js';

const LOG2_10 = Math.log2(10);
const LETTER = /\p{L}/u;
const DECIMAL_AMOUNT =
  /^([+-]?)(?:([0-9][0-9_]*)(?:\.([0-9_]*))?|\.([0-9][0-9_]*))(?:[eE]([+-]?[0-9][0-9_]*))?$/;
const FRACTION_AMOUNT = /^([+-]?)([0-9][0-9_]*)\/([0-9][0-9_]*)$/;

// A suffix multiplier: 10^pow10 x 2^pow2, with its log2 for the bound check.
function descriptor(pow10, pow2) {
  return { pow10, pow2, log2: pow10 * LOG2_10 + pow2 };
}

const MILLI = descriptor(-3, 0);
const DECIMAL_UNITS = [['k', 3], ['m', 6], ['g', 9], ['t', 12], ['p', 15], ['e', 18]];
const BINARY_UNITS = [['ki', 10], ['mi', 20], ['gi', 30], ['ti', 40], ['pi', 50], ['ei', 60]];

const PARSE_UNITS = new Map([['', descriptor(0, 0)]]);
const BYTE_UNITS = new Map([['', descriptor(0, 0)], ['b', descriptor(0, 0)]]);
for (const [suffix, pow10] of DECIMAL_UNITS) {
  PARSE_UNITS.set(suffix, descriptor(pow10, 0));
  BYTE_UNITS.set(suffix, descriptor(pow10, 0));
  BYTE_UNITS.set(`${suffix}b`, descriptor(pow10, 0));
}
for (const [suffix, pow2] of BINARY_UNITS) {
  PARSE_UNITS.set(suffix, descriptor(0, pow2));
  BYTE_UNITS.set(suffix, descriptor(0, pow2));
  BYTE_UNITS.set(`${suffix}b`, descriptor(0, pow2));
}

// The multiplier of `unit`, or the unknown-unit error. In units.parse a lone `m` is milli,
// where the lower-cased map would read it as mega.
function lookup(name, unit, bytes) {
  if (!bytes && unit === 'm') return MILLI;
  const mult = (bytes ? BYTE_UNITS : PARSE_UNITS).get(unit.toLowerCase());
  if (mult === undefined) throw builtinError(name, `unknown unit: ${quote(unit)}`);
  return mult;
}

// Whether the `e`/`E` at `i` begins an exponent: a digit next, or a sign then a digit.
function exponentAhead(text, i) {
  const next = text[i + 1] ?? '';
  if (next >= '0' && next <= '9') return true;
  const after = text[i + 2] ?? '';
  return (next === '+' || next === '-') && after >= '0' && after <= '9';
}

// The amount text and unit text of a resource string, quotes stripped, spaces refused.
function extract(name, value) {
  if (value.includes(' ')) throw builtinError(name, 'spaces not allowed in resource strings');
  let text = value;
  while (text.startsWith('"')) text = text.slice(1);
  while (text.endsWith('"')) text = text.slice(0, -1);
  let exponent = false;
  let i = 0;
  for (const ch of text) {
    if (LETTER.test(ch)) {
      const begins = (ch === 'e' || ch === 'E') && !exponent && i > 0
        && /[0-9.]/.test(text[i - 1]) && exponentAhead(text, i);
      if (!begins) return [text.slice(0, i), text.slice(i)];
      exponent = true;
    }
    i += ch.length;
  }
  return [text, ''];
}

// The exponent field as a bigint, capped far past any mantissa that could cancel it.
function exponentValue(text) {
  const clean = text.replaceAll('_', '');
  const digits = clean.replace(/^[+-]/, '').replace(/^0+/, '');
  if (digits.length > 7) return clean.startsWith('-') ? -10000000n : 10000000n;
  return BigInt(clean);
}

// The parsed amount {sign, coeff, exp10, den, zero}: value sign x coeff x 10^exp10, divided
// by the digit string `den` for a fraction amount (null otherwise); or null when the amount
// text is not a number. `coeff` has no leading or (for a decimal) trailing zero.
function parseAmount(text) {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '_' && !(/[0-9]/.test(text[i - 1] ?? '') && /[0-9]/.test(text[i + 1] ?? ''))) {
      return null;
    }
  }
  const fraction = FRACTION_AMOUNT.exec(text);
  if (fraction !== null) {
    const coeff = fraction[2].replaceAll('_', '').replace(/^0+/, '');
    const den = fraction[3].replaceAll('_', '').replace(/^0+/, '');
    if (den === '') return null;
    return { sign: fraction[1] === '-' ? -1 : 1, coeff, exp10: 0n, den, zero: coeff === '' };
  }
  const m = DECIMAL_AMOUNT.exec(text);
  if (m === null) return null;
  const whole = (m[2] ?? '').replaceAll('_', '');
  const frac = (m[3] ?? m[4] ?? '').replaceAll('_', '');
  const digits = (whole + frac).replace(/^0+/, '');
  const sign = m[1] === '-' ? -1 : 1;
  if (digits === '') return { sign, coeff: '0', exp10: 0n, den: null, zero: true };
  const coeff = digits.replace(/0+$/, '');
  const trailing = BigInt(digits.length - coeff.length);
  const exp10 = (m[5] === undefined ? 0n : exponentValue(m[5])) - BigInt(frac.length) + trailing;
  return { sign, coeff, exp10, den: null, zero: false };
}

// log2 of the digit string read as an integer, plus exp10 decimal orders.
function approxLog2(digits, exp10) {
  const lead = digits.slice(0, 15);
  return Math.log2(Number(lead)) + (digits.length - lead.length + exp10) * LOG2_10;
}

// The sign of (amount x mult) - 2^power, exactly, for a result near the bound.
function compareToBound(amount, mult, power) {
  let left = BigInt(amount.coeff);
  let right = amount.den === null ? 1n : BigInt(amount.den);
  const exp10 = amount.exp10 + BigInt(mult.pow10);
  if (exp10 >= 0n) left *= 10n ** exp10;
  else right *= 10n ** -exp10;
  left <<= BigInt(mult.pow2);
  if (power >= 0) right <<= BigInt(power);
  else left <<= BigInt(-power);
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

// Refuse a result of magnitude at least 2^100000 or below 2^-100001, zero excepted.
function checkBound(name, amount, mult) {
  if (amount.zero) return;
  const limit = BigInt(amount.coeff.length + (amount.den?.length ?? 0) + 40000);
  const approx = approxLog2(amount.coeff, Number(amount.exp10)) + mult.log2
    - (amount.den === null ? 0 : approxLog2(amount.den, 0));
  const tooLarge = amount.exp10 > limit || amount.exp10 < -limit
    || approx > 100000.5 || approx < -100001.5
    || (approx > 99999.5 && compareToBound(amount, mult, 100000) >= 0)
    || (approx < -100000.5 && compareToBound(amount, mult, -100001) < 0);
  if (tooLarge) throw builtinError(name, 'exponent too large');
}

// A fraction amount times the multiplier, as a numerator and denominator.
function fractionRational(amount, mult) {
  let numerator = BigInt(amount.coeff);
  let denominator = BigInt(amount.den);
  if (mult.pow10 >= 0) numerator *= 10n ** BigInt(mult.pow10);
  else denominator *= 10n ** BigInt(-mult.pow10);
  numerator <<= BigInt(mult.pow2);
  return { numerator, denominator };
}

function gcd(a, b) {
  let x = a;
  let y = b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

// The exact result {sign, digits, shift} (value sign x digits x 10^shift, digits with no
// trailing zero), or null for a fraction result whose decimal does not terminate.
function exactResult(amount, mult) {
  let digits;
  let shift;
  if (amount.den === null) {
    digits = mult.pow2 > 0
      ? (BigInt(amount.coeff) << BigInt(mult.pow2)).toString()
      : amount.coeff;
    shift = amount.exp10 + BigInt(mult.pow10);
  } else {
    const rational = fractionRational(amount, mult);
    const common = gcd(rational.numerator, rational.denominator);
    let numerator = rational.numerator / common;
    let denominator = rational.denominator / common;
    let twos = 0;
    while (denominator % 2n === 0n) {
      denominator /= 2n;
      twos++;
    }
    let fives = 0;
    while (denominator % 5n === 0n) {
      denominator /= 5n;
      fives++;
    }
    if (denominator !== 1n) return null;
    const scale = Math.max(twos, fives);
    numerator *= 2n ** BigInt(scale - twos) * 5n ** BigInt(scale - fives);
    digits = numerator.toString();
    shift = BigInt(-scale);
  }
  const trimmed = digits.replace(/0+$/, '');
  return { sign: amount.sign, digits: trimmed, shift: shift + BigInt(digits.length - trimmed.length) };
}

// The number text of an exact result: plain, or in exponent form outside [1e-4, 1e6).
function formatExact({ sign, digits, shift }) {
  const prefix = sign < 0 ? '-' : '';
  if (shift >= 0n) return `${prefix}${digits}${'0'.repeat(Number(shift))}`;
  const point = digits.length + Number(shift);
  const exp = point - 1;
  if (exp < -4 || exp >= 6) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    const signText = exp < 0 ? '-' : '+';
    return `${prefix}${mantissa}e${signText}${String(Math.abs(exp)).padStart(2, '0')}`;
  }
  if (point > 0) return `${prefix}${digits.slice(0, point)}.${digits.slice(point)}`;
  return `${prefix}0.${'0'.repeat(-point)}${digits}`;
}

// The integer text of an exact result truncated toward zero.
function truncExact({ sign, digits, shift }) {
  if (shift >= 0n) return `${sign < 0 ? '-' : ''}${digits}${'0'.repeat(Number(shift))}`;
  const point = digits.length + Number(shift);
  if (point <= 0) return '0';
  return `${sign < 0 ? '-' : ''}${digits.slice(0, point)}`;
}

// A non-terminating fraction result, through L038-arith's division; bytes truncate it.
function floatResult(amount, mult, bytes) {
  const { numerator, denominator } = fractionRational(amount, mult);
  const value = divide(num(`${amount.sign < 0 ? '-' : ''}${numerator}`), num(denominator));
  if (!bytes) return value;
  const d = decimalOf(value);
  if (d.sign === 0 || d.exp <= 0n) return num('0');
  const exp = Number(d.exp);
  const digits = exp >= d.digits.length
    ? d.digits + '0'.repeat(exp - d.digits.length)
    : d.digits.slice(0, exp);
  return num(`${d.sign < 0 ? '-' : ''}${digits}`);
}

function units(name, bytes, [value]) {
  operandOf(name, 1, value, 'string');
  const [amountText, unit] = extract(name, value);
  const label = bytes ? 'byte amount' : 'amount';
  if (amountText === '') throw builtinError(name, `no ${label} provided`);
  const amount = parseAmount(amountText);
  if (amount === null) throw builtinError(name, `could not parse ${label} to a number`);
  const mult = lookup(name, unit, bytes);
  checkBound(name, amount, mult);
  if (amount.zero) return num(bytes || amount.sign > 0 ? '0' : '-0');
  const exact = exactResult(amount, mult);
  if (exact === null) return floatResult(amount, mult, bytes);
  return num(bytes ? truncExact(exact) : formatExact(exact));
}

defineBuiltin('units.parse', { fn: (args) => units('units.parse', false, args) });
defineBuiltin('units.parse_bytes', { fn: (args) => units('units.parse_bytes', true, args) });
