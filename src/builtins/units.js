// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// Both read a number and a unit after it, with the double quotes in the text dropped. units.parse keeps the case of
// the unit's first letter (`m` is milli, `M` mega), computes exactly and writes at most ten decimals; its milli is the
// binary fraction nearest 0.001, as in OPA. units.parse_bytes ignores case, computes as Go's big.Float of 64 bits and
// drops the fraction. The messages name the builtin twice, because OPA's own already do.

import { builtinError, operandOf } from '../core/operands.js';
import { num } from '../core/number.js';
import { builtinOf, defineBuiltin } from '../core/registry.js';
import { bitLen, fromParts, mul, parseFloat } from './arith/bigfloat.js';

const NUMBER = /^([+-]?)([0-9]*)(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]+))?$/;
const MAX_BINARY_EXPONENT = 1e5;
const MAX_EXPONENT_DIGITS = 6;
const DECIMALS = 10;

// The units' prefixes in order: each is worth 1000 times the one before it (1024 with an `i`).
const PREFIXES = 'kmgtpe';

const ONE = Object.freeze({ top: 1n, twos: 0n });

// 0.001 as a float64: top / 2^twos.
function milli() {
  let twos = 0n;
  let x = 0.001;
  for (; !Number.isInteger(x); x *= 2) twos += 1n;
  return { top: BigInt(x), twos };
}

const MILLI = Object.freeze(milli());

/** A text the builtin refuses; its message is OPA's. */
class UnitError extends Error {}

const isExponentMark = (ch) => ch === 'e' || ch === 'E';
const isDigit = (ch) => ch !== undefined && ch >= '0' && ch <= '9';
const isSign = (ch) => ch === '+' || ch === '-';

// Where the unit begins in `text`: the first character that can be in no number; an `e` counts as one of a number
// when a digit or a sign follows.
function unitStart(text) {
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (isExponentMark(ch)) {
      const next = text[i + 1];
      if (!isDigit(next) && !isSign(next)) return i;
      if (isSign(next)) i += 1;
      const digits = /^[0-9]*/.exec(text.slice(i + 1))[0];
      if (digits.length > MAX_EXPONENT_DIGITS) throw new UnitError('exponent too large');
    } else if (!isDigit(ch) && ch !== '.' && !isSign(ch)) {
      return i;
    }
  }
  return text.length;
}

// {neg, digits, exponent} of a number as Go's big.Float and big.Rat read one: digits x 10^exponent; null for none.
function numberOf(text) {
  const m = NUMBER.exec(text);
  if (m === null || (m[2] === '' && !m[3])) return null;
  const fraction = m[3] ?? '';
  return { neg: m[1] === '-', digits: BigInt(m[2] + fraction), exponent: Number(m[4] ?? 0) - fraction.length };
}

const floatOf = ({ neg, digits, exponent }) => parseFloat(`${neg ? '-' : ''}${digits}e${exponent}`);

function split(text) {
  if (text.includes(' ')) throw new UnitError('spaces not allowed in resource strings');
  const at = unitStart(text);
  const number = numberOf(text.slice(0, at));
  if (number !== null && number.digits !== 0n) {
    const float = floatOf(number);
    if (Math.abs(bitLen(float.m) + float.e) > MAX_BINARY_EXPONENT) throw new UnitError('exponent too large');
  }
  return { hasNumber: at > 0, number, unit: text.slice(at) };
}

// What the prefix `letter` (lower case) is worth, or null.
function worthOf(letter, base) {
  const at = PREFIXES.indexOf(letter);
  return letter === '' || at < 0 ? null : base ** BigInt(at + 1);
}

// The unit of units.parse as {top, twos}, or null. The case of the rest of a unit does not matter; a first letter
// may be either case, except that `m` alone is milli.
function scaleOf(unit) {
  if (unit === '') return ONE;
  if (unit === 'm') return MILLI;
  const letter = unit[0].toLowerCase();
  const isBinary = unit.length === 2 && unit[1] === 'i';
  if (!/^[A-Za-z]$/.test(unit[0]) || (unit.length > 1 && !isBinary)) return null;
  const top = worthOf(letter, isBinary ? 1024n : 1000n);
  return top === null ? null : { top, twos: 0n };
}

function bytesScaleOf(unit) {
  if (unit === '') return 1n;
  const m = /^([a-z])(i?)b?$/.exec(unit);
  return m === null ? null : worthOf(m[1], m[2] === 'i' ? 1024n : 1000n);
}

// neg top/bottom as Go writes a big.Rat with ten decimals: an integer plainly, the rest rounded half away from zero.
function decimalText(neg, top, bottom) {
  const sign = neg && top !== 0n ? '-' : '';
  if (top % bottom === 0n) return `${sign}${top / bottom}`;
  const places = 10n ** BigInt(DECIMALS);
  const digits = `${(2n * top * places + bottom) / (2n * bottom)}`.padStart(DECIMALS + 1, '0');
  return `${sign}${digits.slice(0, -DECIMALS)}.${digits.slice(-DECIMALS)}`;
}

// Go's ToLower, by way of the builtin that is it.
const lower = (text) => builtinOf('lower').fn([text], { name: 'lower' });

// OPA takes the first byte of the unit apart from the rest, so a first character of several bytes comes out as that
// many U+FFFD.
function foldRest(unit) {
  if (unit === '') return '';
  const first = String.fromCodePoint(unit.codePointAt(0));
  const width = [...first].map((ch) => encodeURIComponent(ch).length / 3)[0];
  return (first < '\x80' ? first : '\ufffd'.repeat(width)) + lower(unit.slice(first.length));
}

function parseUnits(text) {
  const { hasNumber, number, unit } = split(text);
  if (!hasNumber) throw new UnitError('no amount provided');
  const folded = foldRest(unit);
  const scale = scaleOf(folded);
  if (scale === null) throw new UnitError(`unit ${folded} not recognized`);
  if (number === null) throw new UnitError('could not parse amount to a number');
  const power = 10n ** BigInt(Math.abs(number.exponent));
  const top = number.digits * scale.top * (number.exponent > 0 ? power : 1n);
  return decimalText(number.neg, top, (number.exponent < 0 ? power : 1n) << scale.twos);
}

function parseBytes(text) {
  const { hasNumber, number, unit } = split(lower(text));
  if (!hasNumber) throw new UnitError('no byte amount provided');
  const scale = bytesScaleOf(unit);
  if (scale === null) throw new UnitError(`byte unit ${unit} not recognized`);
  if (number === null) throw new UnitError('could not parse byte amount to a number');
  const { neg, m, e } = mul(floatOf(number), fromParts(scale, 0, 64));
  const whole = e < 0 ? m >> BigInt(-e) : m << BigInt(e);
  return `${neg && whole !== 0n ? '-' : ''}${whole}`;
}

function define(builtin, parse) {
  defineBuiltin(builtin, {
    fn: ([x], { name }) => {
      const text = operandOf(name, 1, x, 'string').replaceAll('"', '');
      try {
        return num(parse(text));
      } catch (e) {
        if (e instanceof UnitError) throw builtinError(name, `${name}: ${e.message}`);
        throw e;
      }
    },
  });
}

define('units.parse', parseUnits);
define('units.parse_bytes', parseBytes);
