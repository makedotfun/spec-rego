// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 topdown/parse_units.go and parse_bytes.go, sharing extractNumAndUnit: the
// amount is the longest prefix of digits, ".", "+", "-" and "e"/"E" (an "e" starts the
// unit unless a digit or sign follows it; more than six exponent digits, or a magnitude
// outside 2^100000 either way as ast.NumberInRange bounds it, is `exponent too large`),
// the rest is the unit. Double quotes are stripped and a space anywhere is refused.
// The unit is judged before the amount is read, so a bad unit masks a bad amount, and an
// empty amount (the string starts with the unit) is its own error. Every failure is
// eval_builtin_error with the builtin's name twice, as OPA's own errors already carry it:
// `units.parse: units.parse: no amount provided` and its kin.
//
// units.parse keeps the amount's case in the unit's first letter and lowercases the rest,
// so "m" is milli, "M" mega, "mi"/"Mi" mebi; the amount is an exact rational (milli the
// float64 0.001 exactly, 1152921504606847/2^60), printed as an integer when it is one and
// otherwise with ten digits after the point, rounded half away from zero, trailing zeros
// kept. units.parse_bytes lowercases the whole string, "m" is mega there and a trailing
// "b" is optional; the amount is a big.Float of 64-bit precision, multiplied by the unit
// at that precision (round to nearest, ties to even, at both steps) and truncated to an
// integer. An amount reads as Go's big.Rat/big.Float scan reads it: an optional sign,
// digits with at most one ".", at least one digit, an optional exponent.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const AMOUNT = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;
const MAX_EXP = 100000n;

// Multipliers as [numerator, denominator] for units.parse.
const PARSE_UNITS = new Map([
  ['', [1n, 1n]], ['m', [1152921504606847n, 2n ** 60n]],
  ['k', [1000n, 1n]], ['K', [1000n, 1n]], ['ki', [1024n, 1n]], ['Ki', [1024n, 1n]],
  ['M', [1000000n, 1n]], ['mi', [1048576n, 1n]], ['Mi', [1048576n, 1n]],
  ['g', [10n ** 9n, 1n]], ['G', [10n ** 9n, 1n]], ['gi', [2n ** 30n, 1n]], ['Gi', [2n ** 30n, 1n]],
  ['t', [10n ** 12n, 1n]], ['T', [10n ** 12n, 1n]], ['ti', [2n ** 40n, 1n]], ['Ti', [2n ** 40n, 1n]],
  ['p', [10n ** 15n, 1n]], ['P', [10n ** 15n, 1n]], ['pi', [2n ** 50n, 1n]], ['Pi', [2n ** 50n, 1n]],
  ['e', [10n ** 18n, 1n]], ['E', [10n ** 18n, 1n]], ['ei', [2n ** 60n, 1n]], ['Ei', [2n ** 60n, 1n]],
]);

const BYTES_UNITS = new Map([
  ['', 1n], ['k', 1000n], ['kb', 1000n], ['ki', 1024n], ['kib', 1024n],
  ['m', 1000000n], ['mb', 1000000n], ['mi', 1048576n], ['mib', 1048576n],
  ['g', 10n ** 9n], ['gb', 10n ** 9n], ['gi', 2n ** 30n], ['gib', 2n ** 30n],
  ['t', 10n ** 12n], ['tb', 10n ** 12n], ['ti', 2n ** 40n], ['tib', 2n ** 40n],
  ['p', 10n ** 15n], ['pb', 10n ** 15n], ['pi', 2n ** 50n], ['pib', 2n ** 50n],
  ['e', 10n ** 18n], ['eb', 10n ** 18n], ['ei', 2n ** 60n], ['eib', 2n ** 60n],
]);

const fail = (name, message) => {
  throw builtinError(name, `${name}: ${message}`);
};

const isDigit = (ch) => ch >= '0' && ch <= '9';

// The amount as {neg, digits, exp10} with value digits * 10^exp10, or null when Go's
// scan would refuse it.
function readAmount(text) {
  const m = AMOUNT.exec(text);
  if (m === null) return null;
  const frac = m[3] ?? m[4] ?? '';
  const digits = BigInt((m[2] ?? '') + frac);
  const exp10 = (m[5] === undefined ? 0 : Number(m[5])) - frac.length;
  return { neg: m[1] === '-' && digits !== 0n, digits, exp10 };
}

// ast.NumberInRange: an unreadable amount is in range; a readable one's binary exponent
// (value in [2^(e-1), 2^e)) must stay within 100000 either way.
function inRange(amount) {
  if (amount === null || amount.digits === 0n) return true;
  const { digits, exp10 } = amount;
  const text = digits.toString();
  const decades = text.length + exp10; // value in [10^(decades-1), 10^decades)
  const lead = Number(text.slice(0, 15));
  const log2 = Math.log2(lead) + (decades - Math.min(15, text.length)) * Math.log2(10);
  if (log2 >= 100000.001 || log2 < -100001.001) return false;
  if (log2 < 99999.999 && log2 > -100000.999) return true;
  // Near a bound, compare exactly: too large at 2^100000, too small below 2^-100001.
  if (decades > 0) {
    const scaled = exp10 >= 0 ? digits * 10n ** BigInt(exp10) : digits;
    const bound = exp10 >= 0 ? 2n ** MAX_EXP : 2n ** MAX_EXP * 10n ** BigInt(-exp10);
    return scaled < bound;
  }
  const scaled = exp10 >= 0 ? digits * 10n ** BigInt(exp10) * 2n ** (MAX_EXP + 1n)
    : digits * 2n ** (MAX_EXP + 1n);
  const bound = exp10 >= 0 ? 1n : 10n ** BigInt(-exp10);
  return scaled >= bound;
}

// extractNumAndUnit: {num, unit}, or null for the exponent-too-large refusal.
function extract(s) {
  let boundary = -1;
  for (let idx = 0; idx < s.length; idx += 1) {
    const r = s[idx];
    if (!isDigit(r) && r !== '.' && r !== 'e' && r !== 'E' && r !== '+' && r !== '-') {
      boundary = idx;
      break;
    }
    if (r === 'e' || r === 'E') {
      const next = s[idx + 1];
      if (next === undefined || !(isDigit(next) || next === '+' || next === '-')) {
        boundary = idx;
        break;
      }
      if (next === '+' || next === '-') idx += 1;
      let end = idx + 1;
      while (end < s.length && isDigit(s[end])) end += 1;
      if (end - idx - 1 > 6) return null;
    }
  }
  if (boundary === 0) return { num: '', unit: s };
  const numText = boundary > 0 ? s.slice(0, boundary) : s;
  const unit = boundary > 0 ? s.slice(boundary) : '';
  return inRange(readAmount(numText)) ? { num: numText, unit } : null;
}

function split(name, s, noAmount) {
  if (s.includes(' ')) fail(name, 'spaces not allowed in resource strings');
  const parts = extract(s);
  if (parts === null) fail(name, 'exponent too large');
  if (parts.num === '') fail(name, noAmount);
  return parts;
}

function parseUnits(raw) {
  const name = 'units.parse';
  const { num: numText, unit: rawUnit } = split(name, raw.replaceAll('"', ''), 'no amount provided');
  const unit = rawUnit.length > 1 ? rawUnit[0] + rawUnit.slice(1).toLowerCase() : rawUnit;
  const mult = PARSE_UNITS.get(unit);
  if (mult === undefined) fail(name, `unit ${unit} not recognized`);
  const amount = readAmount(numText);
  if (amount === null) fail(name, 'could not parse amount to a number');
  let numer = amount.digits * mult[0];
  let denom = mult[1];
  if (amount.exp10 >= 0) numer *= 10n ** BigInt(amount.exp10);
  else denom *= 10n ** BigInt(-amount.exp10);
  const sign = amount.neg ? '-' : '';
  if (numer % denom === 0n) return num(sign + (numer / denom).toString());
  const scaled = numer * 10n ** 10n;
  let rounded = scaled / denom;
  if ((scaled % denom) * 2n >= denom) rounded += 1n;
  const text = rounded.toString().padStart(11, '0');
  return num(`${sign}${text.slice(0, -10)}.${text.slice(-10)}`);
}

const bitLength = (x) => x.toString(2).length;

// p/q rounded to a 64-bit mantissa, nearest even: {m, e} with value m * 2^(e-63) and
// m in [2^63, 2^64). p and q are positive.
function round64(p, q) {
  let e = bitLength(p) - bitLength(q) + 1;
  for (;;) {
    const shift = BigInt(63 - e);
    const numer = shift >= 0n ? p << shift : p;
    const denom = shift >= 0n ? q : q << -shift;
    let m = numer / denom;
    const twice = (numer % denom) * 2n;
    if (twice > denom || (twice === denom && m % 2n === 1n)) m += 1n;
    if (m >= 2n ** 64n) return { m: m >> 1n, e: e + 1 };
    if (m >= 2n ** 63n) return { m, e };
    e -= 1;
  }
}

function parseBytes(raw) {
  const name = 'units.parse_bytes';
  const s = raw.toLowerCase().replaceAll('"', '');
  const { num: numText, unit } = split(name, s, 'no byte amount provided');
  const mult = BYTES_UNITS.get(unit);
  if (mult === undefined) fail(name, `byte unit ${unit} not recognized`);
  const amount = readAmount(numText);
  if (amount === null) fail(name, 'could not parse byte amount to a number');
  if (amount.digits === 0n) return num(0);
  const p = amount.exp10 >= 0 ? amount.digits * 10n ** BigInt(amount.exp10) : amount.digits;
  const q = amount.exp10 >= 0 ? 1n : 10n ** BigInt(-amount.exp10);
  const first = round64(p, q);
  // Multiply by the unit and round to 64 bits again, as big.Float.Mul at precision 64.
  let product = first.m * mult;
  let e = first.e;
  const excess = bitLength(product) - 64;
  if (excess > 0) {
    const kept = product >> BigInt(excess);
    const rest = product - (kept << BigInt(excess));
    const half = 2n ** BigInt(excess - 1);
    product = rest > half || (rest === half && kept % 2n === 1n) ? kept + 1n : kept;
    e += excess;
    if (product >= 2n ** 64n) {
      product >>= 1n;
      e += 1;
    }
  } else if (excess < 0) {
    product <<= BigInt(-excess);
    e += excess;
  }
  const shift = e - 63;
  const total = shift >= 0 ? product << BigInt(shift) : product >> BigInt(-shift);
  return num(amount.neg ? -total : total);
}

defineBuiltin('units.parse', {
  fn: ([v]) => parseUnits(operandOf('units.parse', 1, v, 'string')),
});

defineBuiltin('units.parse_bytes', {
  fn: ([v]) => parseBytes(operandOf('units.parse_bytes', 1, v, 'string')),
});
