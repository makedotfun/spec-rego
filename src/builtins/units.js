// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/parse_units.go and parse_bytes.go share the amount grammar and the error words, but not the
// arithmetic. units.parse multiplies the amount, an exact decimal (big.Rat.SetString), by the unit: an integer
// for every unit but milli, whose multiplier is big.Rat.SetFloat64(0.001), the double nearest 0.001, so
// units.parse("1000m") is 1.0000000000, not 1. An integer result prints as its digits; any other result prints
// as big.Rat.FloatString(10), ten decimal places, halfway away from zero, trailing zeros kept, so a tiny
// fraction prints 0.0000000000 (or -0.0000000000). units.parse_bytes lowercases the whole string first (so its
// m is mega, where units.parse's m is milli and M is mega; every other unit letter is case-insensitive in
// both), computes in a 64-bit big.Float (SetString, then Mul, both at precision 64: L038's bigfloat), and
// truncates toward zero to an integer, so units.parse_bytes("0.001mb") is 999, not 1000. Both remove every
// double quote before anything else, refuse a space, and bound the result's magnitude: an exponent of more
// than six digits, or a result whose decimal order of magnitude passes 10^30102 either way, is
// "exponent too large". A zero amount has no magnitude and is never too large on that count.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { fromParts, mul as mulFloat, parseFloat as parseBigFloat } from './arith/bigfloat.js';

const MAX_EXPONENT_DIGITS = 6;
const MAX_MAGNITUDE_EXPONENT = 30102;

// A multiplier is {num, den, adj}: its value is num/den, and adj is floor(log10 of it), for the magnitude bound.
const intMult = (value, adj) => ({ num: value, den: 1n, adj });
const decimalMult = (power) => intMult(10n ** BigInt(power), power);
const binaryMult = (power, adj) => intMult(1024n ** BigInt(power), adj);
// big.Rat.SetFloat64(0.001): 1152921504606847 x 2^-60.
const MILLI = { num: 1152921504606847n, den: 2n ** 60n, adj: -3 };

const PARSE_UNITS = new Map([
  ['', intMult(1n, 0)],
  ['m', MILLI],
  ['k', decimalMult(3)], ['K', decimalMult(3)],
  ['M', decimalMult(6)],
  ['g', decimalMult(9)], ['G', decimalMult(9)],
  ['t', decimalMult(12)], ['T', decimalMult(12)],
  ['p', decimalMult(15)], ['P', decimalMult(15)],
  ['e', decimalMult(18)], ['E', decimalMult(18)],
  ['ki', binaryMult(1, 3)], ['Ki', binaryMult(1, 3)],
  ['mi', binaryMult(2, 6)], ['Mi', binaryMult(2, 6)],
  ['gi', binaryMult(3, 9)], ['Gi', binaryMult(3, 9)],
  ['ti', binaryMult(4, 12)], ['Ti', binaryMult(4, 12)],
  ['pi', binaryMult(5, 15)], ['Pi', binaryMult(5, 15)],
  ['ei', binaryMult(6, 18)], ['Ei', binaryMult(6, 18)],
]);

const BYTES_UNITS = new Map([
  ['', intMult(1n, 0)],
  ['k', decimalMult(3)], ['kb', decimalMult(3)],
  ['ki', binaryMult(1, 3)], ['kib', binaryMult(1, 3)],
  ['m', decimalMult(6)], ['mb', decimalMult(6)],
  ['mi', binaryMult(2, 6)], ['mib', binaryMult(2, 6)],
  ['g', decimalMult(9)], ['gb', decimalMult(9)],
  ['gi', binaryMult(3, 9)], ['gib', binaryMult(3, 9)],
  ['t', decimalMult(12)], ['tb', decimalMult(12)],
  ['ti', binaryMult(4, 12)], ['tib', binaryMult(4, 12)],
  ['p', decimalMult(15)], ['pb', decimalMult(15)],
  ['pi', binaryMult(5, 15)], ['pib', binaryMult(5, 15)],
  ['e', decimalMult(18)], ['eb', decimalMult(18)],
  ['ei', binaryMult(6, 18)], ['eib', binaryMult(6, 18)],
]);

const AMOUNT = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?)([0-9]+))?$/;
const DIGIT = /\p{Nd}/u;

// The amount text and unit text of `s`: the numeric prefix is digits (Go's unicode.IsDigit), '.', '+' and '-',
// with an 'e'/'E' joining it as an exponent only when a digit already stands before it and an optional sign and
// a digit follow it; a trailing 'e' is the exa unit, not a dangling exponent.
function extractNumAndUnit(s) {
  let i = 0;
  let hasDigit = false;
  while (i < s.length) {
    const ch = String.fromCodePoint(s.codePointAt(i));
    if (ch === 'e' || ch === 'E') {
      if (!hasDigit || !exponentFollows(s, i)) break;
      i += 1;
      continue;
    }
    if (!DIGIT.test(ch) && ch !== '.' && ch !== '+' && ch !== '-') break;
    if (DIGIT.test(ch)) hasDigit = true;
    i += ch.length;
  }
  return [s.slice(0, i), s.slice(i)];
}

function exponentFollows(s, i) {
  let j = i + 1;
  if (s[j] === '+' || s[j] === '-') j += 1;
  return j < s.length && DIGIT.test(String.fromCodePoint(s.codePointAt(j)));
}

// The parsed amount: {neg, digits, exp10, text} with value (-1)^neg x digits x 10^exp10, digits significant
// (no leading or trailing zero, '' for zero), and text the amount as a JSON-like number for big.Float.SetString.
// Throws the builtin's "could not parse" or "exponent too large" error.
function parseAmount(name, amount, byteWord) {
  const m = AMOUNT.exec(amount);
  if (m === null) throw builtinError(name, `could not parse ${byteWord}amount to a number`);
  const [, sign, intPart = '', fracAfterInt = '', fracOnly, expSign = '', expDigits] = m;
  if (expDigits !== undefined && expDigits.length > MAX_EXPONENT_DIGITS) {
    throw builtinError(name, 'exponent too large');
  }
  const frac = fracOnly ?? fracAfterInt;
  const expVal = expDigits === undefined ? 0 : Number(expDigits) * (expSign === '-' ? -1 : 1);
  const all = (intPart + frac).replace(/^0+/, '');
  const digits = all.replace(/0+$/, '');
  const exp10 = expVal - frac.length + (all.length - digits.length);
  const text = `${sign === '-' ? '-' : ''}${intPart || '0'}${frac ? `.${frac}` : ''}${expDigits ? `e${expVal}` : ''}`;
  return { neg: sign === '-', digits, exp10, text };
}

// Whether amount x multiplier carries into the next order of magnitude: the amount's mantissa in [1, 10) times
// the multiplier's mantissa reaches 10, decided on a prefix of the digits long enough to settle it.
function carries(amount, mult) {
  const len = amount.digits.length;
  for (let k = Math.min(len, 25); ; k = Math.min(len, k * 2)) {
    const prefix = BigInt(amount.digits.slice(0, k));
    let left = prefix * mult.num;
    let next = (prefix + 1n) * mult.num;
    let threshold = mult.den;
    if (k + mult.adj >= 0) threshold *= 10n ** BigInt(k + mult.adj);
    else {
      left *= 10n ** BigInt(-k - mult.adj);
      next *= 10n ** BigInt(-k - mult.adj);
    }
    if (left >= threshold) return true;
    if (k === len || next <= threshold) return false;
  }
}

function checkMagnitude(name, amount, mult) {
  if (amount.digits === '') return;
  const approx = amount.digits.length - 1 + amount.exp10 + mult.adj;
  const tooLarge = approx > MAX_MAGNITUDE_EXPONENT
    || approx < -MAX_MAGNITUDE_EXPONENT - 1
    || (approx === MAX_MAGNITUDE_EXPONENT && carries(amount, mult))
    || (approx === -MAX_MAGNITUDE_EXPONENT - 1 && !carries(amount, mult));
  if (tooLarge) throw builtinError(name, 'exponent too large');
}

// The amount and multiplier of `raw`, with OPA's errors in OPA's order: spaces, no amount, unrecognized unit,
// unparseable amount, exponent too large.
function splitAmount(name, raw, bytes) {
  let s = raw.replaceAll('"', '');
  if (bytes) s = s.toLowerCase();
  if (s.includes(' ')) throw builtinError(name, 'spaces not allowed in resource strings');
  const [amountText, unit] = extractNumAndUnit(s);
  const byteWord = bytes ? 'byte ' : '';
  if (amountText === '') throw builtinError(name, `no ${byteWord}amount provided`);
  const key = bytes ? unit : unit.slice(0, 1) + unit.slice(1).toLowerCase();
  const mult = (bytes ? BYTES_UNITS : PARSE_UNITS).get(key);
  if (mult === undefined) throw builtinError(name, `${byteWord}unit ${unit} not recognized`);
  const amount = parseAmount(name, amountText, byteWord);
  checkMagnitude(name, amount, mult);
  return { amount, mult };
}

// The text of the exact product amount x mult: an integer's digits, or FloatString(10) of a non-integer. The
// product is P x 10^e with P a positive integer (milli's denominator 2^60 becomes 5^60 x 10^-60).
function exactText(amount, mult) {
  if (amount.digits === '') return '0';
  const pow2 = mult.den === 1n ? 0 : 60;
  const p = (BigInt(amount.digits) * mult.num * 5n ** BigInt(pow2)).toString();
  const e = amount.exp10 - pow2;
  const sign = amount.neg ? '-' : '';
  if (e >= 0) return sign + p + '0'.repeat(e);
  const point = p.length + e;
  const frac = point > 0 ? p.slice(point) : '0'.repeat(-point) + p;
  if (!/[1-9]/.test(frac)) return sign + (point > 0 ? p.slice(0, point) : '0');
  return sign + floatString10(p, e);
}

// FloatString(10) of P x 10^e (P's digits `p`, a non-integer): rounded to ten decimal places, halfway away
// from zero, trailing zeros kept.
function floatString10(p, e) {
  const shift = e + 10;
  let scaled;
  if (shift >= 0) {
    scaled = p + '0'.repeat(shift);
  } else {
    const keep = p.length + shift;
    const kept = keep > 0 ? p.slice(0, keep) : '';
    const dropped = keep > 0 ? p.slice(keep) : '0'.repeat(-keep) + p;
    scaled = roundUp(kept, dropped);
  }
  const padded = scaled.padStart(11, '0');
  return `${padded.slice(0, -10)}.${padded.slice(-10)}`;
}

// The digit string `kept` (possibly '') rounded up when the dropped digits are at least half a unit.
function roundUp(kept, dropped) {
  const up = dropped[0] >= '5';
  if (!up) return kept === '' ? '0' : kept;
  return (BigInt(kept === '' ? '0' : kept) + 1n).toString();
}

function unitsParse([arg]) {
  const { amount, mult } = splitAmount('units.parse', operandOf('units.parse', 1, arg, 'string'), false);
  return num(exactText(amount, mult));
}

function unitsParseBytes([arg]) {
  const name = 'units.parse_bytes';
  const { amount, mult } = splitAmount(name, operandOf(name, 1, arg, 'string'), true);
  const product = mulFloat(parseBigFloat(amount.text), fromParts(mult.num, 0, 64), 64);
  if (product.m === 0n) return num(0n);
  const magnitude = product.e >= 0 ? product.m << BigInt(product.e) : product.m >> BigInt(-product.e);
  return num(product.neg ? -magnitude : magnitude);
}

defineBuiltin('units.parse', { fn: unitsParse });
defineBuiltin('units.parse_bytes', { fn: unitsParseBytes });
