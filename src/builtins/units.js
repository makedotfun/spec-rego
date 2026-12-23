// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's two resource-quantity parsers (topdown/parse_units.go, topdown/parse_bytes.go),
// which are not Kubernetes' Quantity parser: the amount is a decimal or scientific-notation
// number, the unit a decimal SI (K, M, G, T, P, E) or binary SI (Ki, Mi, Gi, Ti, Pi, Ei) suffix,
// and the two builtins differ in the details that matter:
//
// - Both remove every double quote from the operand, then refuse any remaining ASCII space
//   (`spaces not allowed in resource strings`). The amount is the longest numeric prefix -- an
//   optional sign, digits and dots, then an exponent only when an 'e'/'E' is followed by an
//   optional sign and a digit, so a trailing 'e' is the exa unit, not a dangling exponent. No
//   numeric prefix is `no amount provided` / `no byte amount provided`; an unrecognised unit is
//   reported before a malformed amount (`could not parse amount to a number`, with "byte" in
//   parse_bytes), because OPA looks the unit up first.
// - units.parse keeps the unit's first letter's case and lower-cases the rest, so 'm' is milli
//   and 'M' is mega while every other letter is case-insensitive; a trailing 'b' is not
//   recognised, and neither are 'n' or 'u'. It multiplies exactly, as a rational: the milli
//   multiplier is the float64 nearest 0.001, as OPA's big.Rat.SetFloat64 makes it, so
//   units.parse("1000m") is the non-integer 1.0000000000. An integer result prints as an
//   integer; any other prints with exactly ten decimal places, rounded half away from zero
//   (big.Rat.FloatString(10)), so units.parse("1e-11") is 0.0000000000.
// - units.parse_bytes lower-cases the whole operand first, so 'm' is mega there, and the byte
//   suffix is optional (KB and K, KiB and Ki). It multiplies in a 64-bit big.Float, as OPA
//   does, and truncates toward zero: units.parse_bytes("1.1KiB") is 1126 and
//   units.parse_bytes("0.001mb") is 999, not the exact 1000.
// - A result whose decimal order of magnitude passes 30102 in either direction (the bound
//   OPA's other number paths keep, a binary exponent of 100000) is `exponent too large`,
//   decided from the amount's digits and exponent before anything is expanded, so a
//   40000-digit integer is refused while 1.000...0 with 40000 zeros is 1.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { fromParts, mul, parseFloat } from './arith/bigfloat.js';

// The largest decimal order of magnitude a result may have, in either direction.
const MAX_ORDER = 30102n;
// The milli multiplier as OPA holds it: the float64 nearest 0.001, exactly.
const MILLI = { num: 1152921504606847n, den: 1152921504606846976n, order: -3 };
// [prefix, decimal order, binary power] for K/Ki through E/Ei.
const PREFIXES = [['k', 3, 10], ['m', 6, 20], ['g', 9, 30], ['t', 12, 40], ['p', 15, 50], ['e', 18, 60]];

const multiplier = (value, order) => ({ num: value, den: 1n, order });

// The unit table of one builtin. units.parse is keyed by the unit with its first letter kept
// and the rest lower-cased (milli 'm' apart from mega 'M'); units.parse_bytes by the lower-cased
// unit, byte suffix optional.
function unitTable(bytes) {
  const table = new Map([['', multiplier(1n, 0)]]);
  if (!bytes) table.set('m', MILLI);
  for (const [prefix, order, power] of PREFIXES) {
    const decimal = multiplier(10n ** BigInt(order), order);
    const binary = multiplier(2n ** BigInt(power), order);
    table.set(`${prefix}i`, binary);
    if (bytes) {
      table.set(prefix, decimal);
      table.set(`${prefix}b`, decimal);
      table.set(`${prefix}ib`, binary);
    } else {
      const upper = prefix.toUpperCase();
      if (prefix !== 'm') table.set(prefix, decimal);
      table.set(upper, decimal);
      table.set(`${upper}i`, binary);
    }
  }
  return table;
}

const PARSE_UNITS = unitTable(false);
const BYTE_UNITS = unitTable(true);
const ND = /^\p{Nd}$/u;
const isDigit = (ch) => (ch >= '0' && ch <= '9') || ND.test(ch);

// The numeric prefix of `s` and the unit behind it: an optional sign, digits and dots, and an
// exponent when an 'e'/'E' is followed by an optional sign and at least one digit. A string
// with no numeric prefix at all answers an empty amount.
function extract(s) {
  const chars = [...s];
  let i = chars[0] === '+' || chars[0] === '-' ? 1 : 0;
  const start = i;
  while (i < chars.length && (isDigit(chars[i]) || chars[i] === '.')) i += 1;
  if (i > start && (chars[i] === 'e' || chars[i] === 'E')) {
    let j = i + 1;
    if (chars[j] === '+' || chars[j] === '-') j += 1;
    const digits = j;
    while (j < chars.length && isDigit(chars[j])) j += 1;
    if (j > digits) i = j;
  }
  if (i === 0) return ['', s];
  return [chars.slice(0, i).join(''), chars.slice(i).join('')];
}

const AMOUNT = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;

// The amount's exact shape: {neg, digits, exp} with value digits x 10^exp, digits stripped of
// leading and trailing zeros ('' for zero), or null when the amount is not a number. An
// exponent with more digits than the operand could cancel is flagged, not read.
function parseAmount(text, operandLength) {
  const m = AMOUNT.exec(text);
  if (m === null) return null;
  const frac = m[3] ?? m[4] ?? '';
  const all = (m[2] ?? '') + frac;
  const significant = all.replace(/^0+/, '');
  if (significant === '') return { neg: false, digits: '', exp: 0n };
  const digits = significant.replace(/0+$/, '');
  const trailing = significant.length - digits.length;
  const expText = (m[5] ?? '0').replace(/^([+-]?)0+(?=[0-9])/, '$1');
  if (expText.replace(/^[+-]/, '').length > operandLength + 7) return { tooLarge: true };
  const exp = BigInt(expText) - BigInt(frac.length) + BigInt(trailing);
  return { neg: m[1] === '-', digits, exp };
}

// Whether the result's decimal order of magnitude passes the bound, from the amount's order
// (its most significant digit's place) and the multiplier's, before any expansion.
function tooLarge(amount, mult) {
  if (amount.tooLarge === true) return true;
  const order = amount.exp + BigInt(amount.digits.length - 1) + BigInt(mult.order);
  return order > MAX_ORDER || order < -MAX_ORDER;
}

// units.parse's number: the exact rational amount x multiplier, an integer when it is one and
// otherwise rounded to ten decimal places, half away from zero, trailing zeros kept.
function parseValue(amount, mult) {
  if (amount.digits === '') return num('0');
  let p = BigInt(amount.digits) * mult.num;
  let q = mult.den;
  if (amount.exp >= 0n) p *= 10n ** amount.exp;
  else q *= 10n ** -amount.exp;
  if (amount.neg) p = -p;
  if (p % q === 0n) return num((p / q).toString());
  const scale = 10n ** 10n;
  const magnitude = p < 0n ? -p : p;
  const scaled = (2n * magnitude * scale + q) / (2n * q);
  const frac = (scaled % scale).toString().padStart(10, '0');
  return num(`${p < 0n ? '-' : ''}${scaled / scale}.${frac}`);
}

// units.parse_bytes' number: amount x multiplier in a 64-bit big.Float, truncated toward zero.
function bytesValue(amount, mult) {
  if (amount.digits === '') return num('0');
  const text = `${amount.neg ? '-' : ''}${amount.digits}e${amount.exp}`;
  const product = mul(parseFloat(text), fromParts(mult.num, 0, 64));
  const magnitude = product.e >= 0
    ? product.m << BigInt(product.e)
    : product.m >> BigInt(-product.e);
  return num(product.neg ? -magnitude : magnitude);
}

function units([value], bytes) {
  const name = bytes ? 'units.parse_bytes' : 'units.parse';
  operandOf(name, 1, value, 'string');
  let s = value.replaceAll('"', '');
  if (bytes) s = s.toLowerCase();
  if (s.includes(' ')) throw builtinError(name, 'spaces not allowed in resource strings');
  const [amountText, unitText] = extract(s);
  if (amountText === '') {
    throw builtinError(name, bytes ? 'no byte amount provided' : 'no amount provided');
  }
  const unit = bytes || unitText.length < 2
    ? unitText
    : unitText[0] + unitText.slice(1).toLowerCase();
  const mult = (bytes ? BYTE_UNITS : PARSE_UNITS).get(unit);
  if (mult === undefined) throw builtinError(name, `unit ${unit} not recognized`);
  const amount = parseAmount(amountText, s.length);
  if (amount === null) {
    throw builtinError(name, bytes
      ? 'could not parse byte amount to a number'
      : 'could not parse amount to a number');
  }
  if (amount.digits !== '' && tooLarge(amount, mult)) {
    throw builtinError(name, 'exponent too large');
  }
  return bytes ? bytesValue(amount, mult) : parseValue(amount, mult);
}

defineBuiltin('units.parse', { fn: (args) => units(args, false) });
defineBuiltin('units.parse_bytes', { fn: (args) => units(args, true) });
