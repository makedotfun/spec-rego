// L041-to-number: to_number, format_int. Its row is in DESIGN.md "Leaves".
//
// to_number is OPA's cast (topdown/casts.go): a number stands as it is, true is 1, and false and null are 0. A
// string is read as Go's strconv.ParseFloat reads it, at float64 precision: a decimal or hexadecimal float in Go
// literal syntax (a sign, ".5", "5.", underscores between digits, "0x1.8p1"), so a long digit string keeps only
// the digits a float64 keeps, and the answer is written in fixed notation, never with an exponent, as
// strconv.FormatFloat(f, 'f', -1, 64) writes it ("1e21" is 1000000000000000000000, "-0" stays -0). The spellings
// ParseFloat takes for NaN and the infinities, in any case, are refused with eval_type_error instead, since no
// Rego number is one of those: "nan" and a signed "inf"/"infinity" are those spellings, while a signed "nan"
// is no spelling ParseFloat takes and is an invalid syntax like any other unreadable string, an
// eval_builtin_error in ParseFloat's words (`strconv.ParseFloat: parsing "broken": invalid syntax`), and a
// magnitude past float64 is
// the same error ending `value out of range`, while one too small to hold is 0. An array, object or set operand
// is an eval_type_error naming the four types the cast takes.
//
// format_int writes a number in base 2, 8, 10 or 16, truncated toward zero: an integer value (a plain integer
// literal, or a fraction or exponent form of one) is exact however many digits it has, and any other operand
// first goes through a big.Float of 64 bits' precision, as L039-rounding's operands do, so a fraction within
// half an ulp below an integer already is that integer. The base is read as OPA's IntOperand reads an integer
// (util.Atoi64: digits, zeros after a decimal point allowed, fitting an int64, so `16.0` is a base and `1.6e1`
// is not), and a base outside the four is `format_int: operand 2 must be one of {2, 8, 10, 16}`.

import { num, toBigInt } from '../core/number.js';
import { builtinError, operandEnumError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isNumber } from '../core/value.js';
import { parseFloat } from './arith/bigfloat.js';

const DECIMAL = /^[+-]?(?:[0-9](?:_?[0-9])*(?:\.(?:[0-9](?:_?[0-9])*)?)?|\.[0-9](?:_?[0-9])*)(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/;
const HEX = /^([+-]?)0[xX]_?([0-9a-fA-F](?:_?[0-9a-fA-F])*(?:\.(?:[0-9a-fA-F](?:_?[0-9a-fA-F])*)?)?|\.[0-9a-fA-F](?:_?[0-9a-fA-F])*)[pP]([+-]?[0-9](?:_?[0-9])*)$/;
const NON_FINITE = /^(?:[+-]?inf(?:inity)?|nan)$/i;

// The float64 mantissa x 2^exp2 (mantissa a positive bigint), rounded to nearest even in one step at the
// precision the result's exponent allows (53 bits for a normal, fewer for a subnormal, whose ulp is fixed at
// 2^-1074), as a JS number; an infinity past float64, 0 below half the smallest subnormal. Rounding first to
// 53 bits and then scaling down would round twice in the subnormal range and land a ulp off.
function scaledFloat(mantissa, exp2) {
  const bits = mantissa.toString(2).length;
  const topExp = exp2 + bits - 1;
  if (topExp >= 1024) return Infinity;
  if (topExp < -1075) return 0;
  let ulpExp = Math.max(topExp - 52, -1074);
  const shift = ulpExp - exp2;
  let scaled;
  if (shift <= 0) {
    scaled = mantissa << BigInt(-shift);
  } else {
    const s = BigInt(shift);
    scaled = mantissa >> s;
    const rest = mantissa - (scaled << s);
    const half = 1n << (s - 1n);
    if (rest > half || (rest === half && (scaled & 1n) === 1n)) scaled += 1n;
  }
  if (scaled >= (1n << 53n)) {
    scaled >>= 1n;
    ulpExp += 1;
  }
  if (scaled === 0n) return 0;
  const view = new DataView(new ArrayBuffer(8));
  if (scaled < (1n << 52n)) {
    view.setBigUint64(0, scaled);
  } else {
    const expField = BigInt(ulpExp + 52 + 1023);
    if (expField >= 2047n) return Infinity;
    view.setBigUint64(0, (expField << 52n) | (scaled - (1n << 52n)));
  }
  return view.getFloat64(0);
}

// Go's strconv.ParseFloat(s, 64) for a string that is not a NaN or infinity spelling: the float64 it reads, an
// infinity when the magnitude is past float64, or null when the syntax is not a Go float's.
function goParseFloat(s) {
  if (DECIMAL.test(s)) return Number(s.replace(/_/g, ''));
  const m = HEX.exec(s);
  if (m === null) return null;
  const mantissa = m[2].replace(/_/g, '');
  const dot = mantissa.indexOf('.');
  const digits = mantissa.replace('.', '');
  const fracDigits = dot === -1 ? 0 : mantissa.length - dot - 1;
  const mant = BigInt(`0x${digits}`);
  if (mant === 0n) return m[1] === '-' ? -0 : 0;
  const exp2 = Number(m[3].replace(/_/g, '')) - 4 * fracDigits;
  const f = scaledFloat(mant, exp2);
  return m[1] === '-' ? -f : f;
}

// strconv.FormatFloat(f, 'f', -1, 64): the shortest digits that read back as f, written without an exponent.
// JavaScript's String(f) has the same digits but may use an exponent, which is expanded here.
function fixedText(f) {
  if (Object.is(f, -0)) return '-0';
  const text = String(f);
  const e = text.indexOf('e');
  if (e === -1) return text;
  const mantissa = text.slice(0, e);
  const exp = Number(text.slice(e + 1));
  const sign = mantissa.startsWith('-') ? '-' : '';
  const unsigned = mantissa.replace('-', '');
  const digits = unsigned.replace('.', '');
  const point = unsigned.indexOf('.');
  const places = (point === -1 ? digits.length : point) + exp;
  if (places <= 0) return `${sign}0.${'0'.repeat(-places)}${digits}`;
  if (places >= digits.length) return sign + digits.padEnd(places, '0');
  return `${sign}${digits.slice(0, places)}.${digits.slice(places)}`;
}

function stringToNumber(s) {
  if (NON_FINITE.test(s)) throw operandTypeError('to_number', 1, s, 'number');
  const f = goParseFloat(s);
  if (f === null) {
    throw builtinError('to_number', `strconv.ParseFloat: parsing ${quote(s)}: invalid syntax`);
  }
  if (!Number.isFinite(f)) {
    throw builtinError('to_number', `strconv.ParseFloat: parsing ${quote(s)}: value out of range`);
  }
  return num(fixedText(f));
}

function toNumber([value]) {
  if (isNumber(value)) return value;
  if (value === true) return num(1n);
  if (value === false || value === null) return num(0n);
  if (typeof value === 'string') return stringToNumber(value);
  throw operandTypeError('to_number', 1, value, 'null', 'boolean', 'number', 'string');
}

// The integer operand at `pos` as a bigint, as OPA's IntOperand reads it (util.Atoi64), or its eval_type_error:
// digits with an optional sign, nothing but zeros after a decimal point, at most 19 characters after the sign,
// and the value inside an int64.
function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const dot = value.text.indexOf('.');
  const head = dot === -1 ? value.text : value.text.slice(0, dot);
  const tail = dot === -1 ? '' : value.text.slice(dot + 1);
  const spelled = /^-?[0-9]+$/.test(head) && (dot === -1 || /^0+$/.test(tail));
  const n = spelled && value.text.replace('-', '').length <= 19 ? BigInt(head) : null;
  if (n === null || n < -(2n ** 63n) || n > 2n ** 63n - 1n) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return n;
}

// builtins.NumberToInt: the integer value of `n` as a bigint, exact in any spelling, or null when `n` is not
// an integer. A plain integer literal past toBigInt's digit cap is still read exactly.
function integerOf(n) {
  const i = toBigInt(n);
  if (i !== null) return i;
  return /^-?[0-9]+$/.test(n.text) ? BigInt(n.text) : null;
}

function formatInt([value, baseValue]) {
  if (!isNumber(value)) throw operandTypeError('format_int', 1, value, 'number');
  const base = intOperand('format_int', 2, baseValue);
  if (base !== 2n && base !== 8n && base !== 10n && base !== 16n) {
    throw operandEnumError('format_int', 2, 2, 8, 10, 16);
  }
  let i = integerOf(value);
  if (i === null) {
    const f = parseFloat(value.text);
    const mag = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
    i = f.neg ? -mag : mag;
  }
  return i.toString(Number(base));
}

defineBuiltin('to_number', { fn: toNumber });
defineBuiltin('format_int', { fn: formatInt });
