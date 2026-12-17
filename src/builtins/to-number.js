// L041-to-number: to_number, format_int. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/casts.go (builtinToNumber) and v1/topdown/strings.go (builtinFormatInt),
// with ast.NumberChecked and checkExponent/smallExponent/validateNumber from v1/ast/term.go,
// copyright The OPA Authors, Apache License 2.0 (NOTICE.md).
//
// to_number: null, boolean and number pass through (0, 1/0, itself); a string is refused when,
// after removing leading signs, it names inf, infinity or nan, must pass Go's strconv.ParseFloat
// (overflow is "value out of range", any other non-number text "invalid syntax"), and must pass
// NumberChecked: an exponent past the small-exponent shortcut is checked against big.Float's
// int32 exponent window (failure "invalid float") and the 100000 binary-exponent bound ("number
// too big"). The accepted text is kept exactly.
//
// format_int: base is the number text 2, 8, 10 or 16; base 10 answers an int64 text directly;
// an integer text formats exactly as big.Int; anything else is read as a 64-bit big.Float and
// truncated toward zero.

import { isNumberText, num } from '../core/number.js';
import { builtinError, operandEnumError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isBoolean, isNumber, isString } from '../core/value.js';
import { bitLen, parseFloat as parseFloatBig } from './arith/bigfloat.js';

const MIN64 = -(2n ** 63n);
const MAX64 = 2n ** 63n - 1n;
const MIN32 = -(2n ** 31n);
const MAX32 = 2n ** 31n - 1n;
const PLAIN_INT = /^[+-]?[0-9]+$/;
const EXPONENT = /^[+-]?[0-9]+$/;
const NUMBER_PARTS = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/;

// util.Atoi64: digits after an optional sign, a decimal point allowed when only zeros follow it, at
// most 19 characters after the sign, within the signed 64-bit range.
const ATOI_TEXT = /^([+-]?)([0-9]*)(?:\.(0*))?$/;

function atoi64(text) {
  const parts = ATOI_TEXT.exec(text);
  if (parts === null) return null;
  const sLen = text.length - parts[1].length;
  if (sLen === 0 || sLen > 19) return null;
  const mag = parts[2] === '' ? 0n : BigInt(parts[2]);
  const negative = parts[1] === '-';
  const limit = negative ? 2n ** 63n : 2n ** 63n - 1n;
  if (mag > limit) return null;
  return negative ? -mag : mag;
}

function isSpecialFloat(text) {
  return /^[+-]*(?:inf|infinity|nan)$/i.test(text);
}

function expInt64(expText) {
  if (!EXPONENT.test(expText)) return null;
  const v = BigInt(expText);
  return v < MIN64 || v > MAX64 ? null : v;
}

function smallExponent(index, exp) {
  const neg = BigInt.asIntN(64, -exp);
  const max = exp > neg ? exp : neg;
  const total = BigInt.asIntN(64, BigInt(index) + max);
  return total <= 25000n;
}

function validateNumber(text) {
  const parts = NUMBER_PARTS.exec(text);
  const frac = parts[3] ?? '';
  const expText = parts[4];
  let exp = 0n;
  if (expText !== undefined) {
    exp = expInt64(expText);
    if (exp === null) throw builtinError('to_number', 'invalid number: invalid float');
  }
  const mant = BigInt(parts[2] + frac);
  if (mant === 0n) return;
  const start = BigInt.asIntN(64, BigInt(bitLen(mant)) + exp - BigInt(frac.length));
  if (start < MIN32 || start > MAX32) throw builtinError('to_number', 'invalid number: invalid float');
  const f = parseFloatBig(text, 64);
  const fin = f.e + bitLen(f.m);
  if (fin > MAX32) throw builtinError('to_number', 'invalid number: number too big');
  if (fin < MIN32) return;
  if (fin > 100000 || fin < -100000) throw builtinError('to_number', 'invalid number: number too big');
}

function checkExponent(text) {
  const lower = text.indexOf('e');
  const upper = text.indexOf('E');
  const index = lower >= 0 ? lower : upper;
  if (index < 0) return;
  const exp = expInt64(text.slice(index + 1));
  if (exp !== null && smallExponent(index, exp)) return;
  validateNumber(text);
}

function toNumber(value) {
  if (value === null) return num(0);
  if (isBoolean(value)) return num(value ? 1 : 0);
  if (isNumber(value)) return value;
  if (!isString(value)) throw operandTypeError('to_number', 1, value, 'null', 'boolean', 'number', 'string');
  const text = value;
  if (isSpecialFloat(text)) throw operandTypeError('to_number', 1, value, 'valid number string');
  if (!isNumberText(text)) {
    throw builtinError('to_number', `strconv.ParseFloat: parsing ${quote(text)}: invalid syntax`);
  }
  if (!Number.isFinite(Number(text))) {
    throw builtinError('to_number', `strconv.ParseFloat: parsing ${quote(text)}: value out of range`);
  }
  checkExponent(text);
  return num(text);
}

function truncFloat(f) {
  if (f.m === 0n) return 0n;
  if (f.e >= 0) {
    const mag = f.m << BigInt(f.e);
    return f.neg ? -mag : mag;
  }
  const q = f.m >> BigInt(-f.e);
  return f.neg ? -q : q;
}

const RADIX = { 2: 2, 8: 8, 10: 10, 16: 16 };

function formatInt(value, base) {
  if (!isNumber(value)) throw operandTypeError('format_int', 1, value, 'number');
  if (!isNumber(base)) throw operandTypeError('format_int', 2, base, 'number');
  const radix = RADIX[base.text];
  if (radix === undefined) throw operandEnumError('format_int', 2, '2', '8', '10', '16');
  if (base.text === '10') {
    const i = atoi64(value.text);
    if (i !== null) return i.toString();
  }
  if (PLAIN_INT.test(value.text)) return BigInt(value.text).toString(radix);
  return truncFloat(parseFloatBig(value.text)).toString(radix);
}

defineBuiltin('to_number', { fn: ([value]) => toNumber(value) });
defineBuiltin('format_int', { fn: ([value, base]) => formatInt(value, base) });
