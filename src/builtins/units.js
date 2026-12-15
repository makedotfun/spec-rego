// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// A quantity is an amount and a suffix: `500m`, `1.1Ki`, `3.2E2MiB`, a bare number, in double quotes if the
// string carries them. The amount is a decimal number, in scientific notation when an `e` or `E` is followed by
// an optionally signed exponent; an `e` that is not is the exa suffix (`5E` is five exa, not a broken exponent).
// Suffixes are read lower-case, save that in units.parse a lone `m` is milli and `M` is mega; the decimal
// suffixes are powers of a thousand, the `i` suffixes powers of 1024, and units.parse_bytes also takes a
// trailing `b` on either. The value is exact: the amount's digits times the suffix's integer (a milli is a
// shift of the decimal point), so `500m`, `0.0005K` and `0.0000005M` are each exactly 0.5, as OPA's are since
// its issue 4856. units.parse writes that exact decimal, with no trailing zeros and no decimal point on an
// integer; units.parse_bytes rounds it to the nearest integer, halves away from zero. An amount whose binary
// exponent passes 100000 in magnitude is refused as `exponent too large`, however it is written (`1e999999`, a
// 40001-digit integer), while a long mantissa of low exponent (`1.` and 40000 zeros) is not.

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

// The suffixes of units.parse, lower-case, and the integer each multiplies by. A lone `m` is milli, handled
// apart; the `m` here is what `M` lower-cases to, mega.
const DECIMAL = new Map(Object.entries({
  '': '1',
  k: '1000',
  m: '1000000',
  g: '1000000000',
  t: '1000000000000',
  p: '1000000000000000',
  e: '1000000000000000000',
  ki: '1024',
  mi: '1048576',
  gi: '1073741824',
  ti: '1099511627776',
  pi: '1125899906842624',
  ei: '1152921504606846976',
}));

// units.parse_bytes: the same suffixes, each also with a trailing `b` (`kb`, `kib`), and `m` is mega there.
const BYTES = new Map(DECIMAL);
for (const [suffix, multiplier] of DECIMAL) {
  if (suffix !== '') BYTES.set(`${suffix}b`, multiplier);
}

const AMOUNT = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;
const MAX_BINARY_EXPONENT = 100000;

const isDigit = (ch) => ch >= '0' && ch <= '9';
const couldNotParse = (bytes) => `could not parse ${bytes ? 'byte ' : ''}amount to a number`;

// The [amount, suffix] a quantity string splits into, or null when it carries no amount at all: an optional
// sign, digits and decimal points, and an exponent when an `e` is followed by an optionally signed digit.
function splitAmount(text) {
  let i = text[0] === '+' || text[0] === '-' ? 1 : 0;
  const start = i;
  while (i < text.length && (isDigit(text[i]) || text[i] === '.')) i += 1;
  if (i === start) return null;
  if (text[i] === 'e' || text[i] === 'E') {
    let j = i + 1;
    if (text[j] === '+' || text[j] === '-') j += 1;
    if (j < text.length && isDigit(text[j])) {
      i = j;
      while (i < text.length && isDigit(text[i])) i += 1;
    }
  }
  return [text.slice(0, i), text.slice(i)];
}

// The value of an exponent part, capped far past the bound: a longer run of digits than any amount string
// could offset is simply too large, and a zero amount never reaches the check that uses this.
function exponentValue(part) {
  if (part === undefined) return 0;
  const negative = part[0] === '-';
  const digits = part.replace(/^[+-]?0*/, '');
  if (digits.length > 9) return negative ? -1000000000 : 1000000000;
  return (negative ? -1 : 1) * Number(digits || '0');
}

// The exact decimal of an amount text: {sign, digits, exp} with value sign x digits x 10^exp, digits with no
// leading or trailing zero ('' for zero, whose sign is then ''), or a thrown builtin error of `name`.
function amountDecimal(name, bytes, text) {
  const match = AMOUNT.exec(text);
  if (match === null) throw builtinError(name, couldNotParse(bytes));
  const [, sign, intPart, fracPart, fracOnly, expPart] = match;
  const int = intPart ?? '0';
  const frac = fracPart ?? fracOnly ?? '';
  const all = int + frac;
  const first = all.search(/[1-9]/);
  if (first === -1) return { sign: '', digits: '', exp: 0 };
  const exp = exponentValue(expPart);
  // The amount's magnitude as a binary exponent, from its decimal exponent and leading digits: the bound is
  // on the value, so a long run of zeros in the mantissa neither trips it nor hides a large exponent.
  const decimalExp = exp + int.length - first - 1;
  const lead = all.slice(first, first + 15);
  const mantissa = Number(lead) / 10 ** (lead.length - 1);
  const binaryExp = Math.floor(decimalExp * Math.log2(10) + Math.log2(mantissa)) + 1;
  if (binaryExp > MAX_BINARY_EXPONENT || binaryExp < -MAX_BINARY_EXPONENT) {
    throw builtinError(name, 'exponent too large');
  }
  const significant = all.slice(first).replace(/0+$/, '');
  const trailing = all.length - first - significant.length;
  return { sign: sign === '-' ? '-' : '', digits: significant, exp: exp - frac.length + trailing };
}

// The integer a suffix multiplies by, and the power of ten it shifts by (a milli), or a thrown error: a
// suffix neither table knows is an amount that could not be parsed, as a malformed amount is.
function suffixScale(name, bytes, suffix) {
  if (!bytes && suffix === 'm') return { multiplier: 1n, shift: -3 };
  const multiplier = (bytes ? BYTES : DECIMAL).get(suffix.toLowerCase());
  if (multiplier === undefined) throw builtinError(name, couldNotParse(bytes));
  return { multiplier: BigInt(multiplier), shift: 0 };
}

// The exact decimal `amount` scaled by a suffix: the digits times the suffix's integer, trailing zeros
// folded into the exponent.
function scaled(amount, { multiplier, shift }) {
  if (amount.digits === '') return amount;
  const product = (BigInt(amount.digits) * multiplier).toString();
  const digits = product.replace(/0+$/, '');
  return { sign: amount.sign, digits, exp: amount.exp + shift + (product.length - digits.length) };
}

// The plain decimal text of a scaled amount: no trailing zeros, no point on an integer, a leading `0.` on a
// fraction. The exponent bound keeps the run of zeros this writes to some thirty thousand.
function decimalText({ sign, digits, exp }) {
  if (digits === '') return '0';
  const point = digits.length + exp;
  if (exp >= 0) return `${sign}${digits}${'0'.repeat(exp)}`;
  if (point > 0) return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
  return `${sign}0.${'0'.repeat(-point)}${digits}`;
}

// The integer text of a scaled amount rounded to the nearest integer, halves away from zero: the first
// dropped digit decides, the digits carrying no trailing zero for a half to hide behind.
function roundedText({ sign, digits, exp }) {
  if (digits === '') return '0';
  if (exp >= 0) return `${sign}${digits}${'0'.repeat(exp)}`;
  const point = digits.length + exp;
  if (point < 0) return '0';
  if (point === 0) return digits[0] >= '5' ? `${sign}1` : '0';
  const whole = digits.slice(0, point);
  const rounded = digits[point] >= '5' ? (BigInt(whole) + 1n).toString() : whole;
  return `${sign}${rounded}`;
}

function parseUnits(name, bytes, [value]) {
  if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
  const text = value.replace(/^"+/, '').replace(/"+$/, '');
  if (text.includes(' ')) throw builtinError(name, 'spaces not allowed in resource strings');
  const split = splitAmount(text);
  if (split === null) throw builtinError(name, bytes ? 'no byte amount provided' : 'no amount provided');
  const amount = amountDecimal(name, bytes, split[0]);
  const result = scaled(amount, suffixScale(name, bytes, split[1]));
  return num(bytes ? roundedText(result) : decimalText(result));
}

defineBuiltin('units.parse', { fn: (args) => parseUnits('units.parse', false, args) });
defineBuiltin('units.parse_bytes', { fn: (args) => parseUnits('units.parse_bytes', true, args) });
