// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// A resource string is a decimal amount (plain or scientific notation) with an optional
// unit suffix. Decimal suffixes scale by powers of ten (k/K, M, G, T, P, E), binary ones
// by powers of 1024 (Ki, Mi, Gi, Ti, Pi, Ei); units.parse_bytes also accepts a trailing
// b/B on either kind and is case-insensitive throughout, so its m is mega. units.parse
// keeps one case distinction: a bare m is milli (10^-3) and M is mega, while every other
// suffix is read case-insensitively. Surrounding double quotes are removed first, and
// spaces anywhere are refused. The amount is computed exactly with BigInt rational
// arithmetic, so 0.0000005M is exactly 0.5; units.parse_bytes then rounds to a whole
// number of bytes, halves away from zero. An amount whose decimal exponent (or count of
// significant digits) exceeds the bound below is refused as "exponent too large" rather
// than expanded.

import { CODES, regoError } from '../core/errors.js';
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';

const MAX_EXPONENT = 32768;

// Suffix (lowercased) -> [kind, power]: 'dec' scales by 10^(3*power), 'bin' by 1024^power.
const SUFFIXES = {
  k: ['dec', 1], m: ['dec', 2], g: ['dec', 3], t: ['dec', 4], p: ['dec', 5], e: ['dec', 6],
  ki: ['bin', 1], mi: ['bin', 2], gi: ['bin', 3], ti: ['bin', 4], pi: ['bin', 5], ei: ['bin', 6],
};

// The amount at the head of the string: sign, digits with an optional fraction (or a
// bare fraction), and an optional scientific exponent. The exponent part only counts
// when digits follow the e/E, so a trailing e/E stays the exa suffix ("10e", "5E").
const AMOUNT = /^([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))(?:[eE]([+-]?[0-9]+))?/;

function fail(name, message) {
  throw regoError(CODES.evalBuiltin, `${name}: ${message}`);
}

// Splits a resource string into {sign, digits, scale, exponent, milli, suffix} where the
// amount is sign * digits * 10^(exponent - scale), digits a BigInt, or throws.
function splitAmount(name, bytes, text) {
  const label = bytes ? 'byte amount' : 'amount';
  const stripped = text.replace(/"/g, '');
  if (/\s/.test(stripped)) fail(name, 'spaces not allowed in resource strings');
  const m = AMOUNT.exec(stripped);
  if (m === null) fail(name, `no ${label} provided`);
  const rest = stripped.slice(m[0].length);
  let milli = false;
  let suffix = '';
  if (!bytes && rest === 'm') {
    milli = true;
  } else {
    suffix = rest.toLowerCase();
    if (bytes && suffix.endsWith('b') && suffix.length > 1) suffix = suffix.slice(0, -1);
    if (suffix !== '' && !(suffix in SUFFIXES)) {
      fail(name, `could not parse ${label} to a number`);
    }
  }
  const amountText = m[1];
  const dot = amountText.indexOf('.');
  const intPart = (dot === -1 ? amountText : amountText.slice(0, dot)).replace(/^[+-]/, '');
  const fracPart = dot === -1 ? '' : amountText.slice(dot + 1);
  const significant = (intPart + fracPart).replace(/^0+/, '').replace(/0+$/, '');
  const exponent = m[2] === undefined ? 0 : Number(m[2]);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > MAX_EXPONENT
    || significant.length > MAX_EXPONENT
    || Math.abs(exponent + intPart.replace(/^0+/, '').length) > MAX_EXPONENT) {
    fail(name, 'exponent too large');
  }
  return {
    sign: amountText.startsWith('-') ? -1n : 1n,
    digits: BigInt(intPart + fracPart || '0'),
    scale: fracPart.length,
    exponent,
    milli,
    suffix,
  };
}

// The exact value as [numerator, denominator] BigInts (denominator positive).
function rational({ sign, digits, scale, exponent, milli, suffix }) {
  let numerator = sign * digits;
  let denominator = 1n;
  let power10 = exponent - scale + (milli ? -3 : 0);
  if (suffix !== '') {
    const [kind, power] = SUFFIXES[suffix];
    if (kind === 'dec') power10 += 3 * power;
    else numerator *= 1024n ** BigInt(power);
  }
  if (power10 >= 0) numerator *= 10n ** BigInt(power10);
  else denominator = 10n ** BigInt(-power10);
  return [numerator, denominator];
}

// A terminating decimal (denominator of the form 2^a * 5^b) as JSON number text,
// in scientific form when the exponent is far from zero.
function decimalText(numerator, denominator) {
  if (numerator === 0n) return '0';
  const sign = numerator < 0n ? '-' : '';
  let n = numerator < 0n ? -numerator : numerator;
  let d = denominator;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) { d /= 2n; twos += 1; }
  while (d % 5n === 0n) { d /= 5n; fives += 1; }
  const places = Math.max(twos, fives);
  n *= 2n ** BigInt(places - twos) * 5n ** BigInt(places - fives);
  let digits = n.toString();
  const exp = digits.length - places; // value = 0.digits * 10^exp, before trimming zeros
  digits = digits.replace(/0+$/, '');
  if (exp > 21 || exp < -6) {
    const mantissa = digits.length === 1 ? digits : `${digits[0]}.${digits.slice(1)}`;
    return `${sign}${mantissa}e${exp - 1}`;
  }
  if (exp <= 0) return `${sign}0.${'0'.repeat(-exp)}${digits}`;
  if (exp >= digits.length) return sign + digits + '0'.repeat(exp - digits.length);
  return `${sign}${digits.slice(0, exp)}.${digits.slice(exp)}`;
}

function parseUnits([text]) {
  const [numerator, denominator] = rational(splitAmount('units.parse', false, text));
  return num(decimalText(numerator, denominator));
}

function parseBytes([text]) {
  const [numerator, denominator] = rational(splitAmount('units.parse_bytes', true, text));
  // Round to whole bytes, halves away from zero.
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  let whole = magnitude / denominator;
  if ((magnitude % denominator) * 2n >= denominator) whole += 1n;
  return num(negative ? -whole : whole);
}

defineBuiltin('units.parse', { fn: parseUnits });
defineBuiltin('units.parse_bytes', { fn: parseBytes });
