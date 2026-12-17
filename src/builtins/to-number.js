// L041-to-number: to_number, format_int. Its row is in DESIGN.md "Leaves".
//
// to_number answers a number as itself, true as 1, false and null as 0, and a string as the number Go's
// strconv.ParseFloat reads it as: a decimal or hexadecimal float, underscores between digits as in a Go
// literal, its own text kept when that text is already a JSON number. "Inf", "Infinity" and "NaN" in any case,
// under any run of signs, are refused as the type error "must be valid number string but got string", as OPA
// refuses them since v1.0; a string ParseFloat cannot read, or one overflowing float64, is its error as an
// eval_builtin_error (underflow to zero is no error, and the text is kept). Any other type is the operand type
// error over the four it takes.
//
// format_int writes the integer part of its number in base 2, 8, 10 or 16, a negative with its sign first. The
// base is the number's own text switched on ("16" only: 16.0 and 1.6e1 are the enum error). A number written as
// a plain integer truncates exactly at any size; any other form is read at 64 bits of binary precision first,
// as OPA's big.Float path reads it, then truncated toward zero.

import { isNumberText, num } from '../core/number.js';
import { builtinError, operandEnumError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isBoolean, isNumber, isString } from '../core/value.js';
import { parseFloat } from './arith/bigfloat.js';

const NON_FINITE = /^[+-]*(?:inf(?:inity)?|nan)$/i;
// Go's ParseFloat grammar: a decimal float, or a hexadecimal float with its p exponent, underscores between
// digits (or after the 0x) as in a Go literal.
const DECIMAL = /^[+-]?(?:[0-9](?:_?[0-9])*(?:\.(?:[0-9](?:_?[0-9])*)?)?|\.[0-9](?:_?[0-9])*)(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/;
const HEX = /^([+-]?)0[xX]_?([0-9a-fA-F](?:_?[0-9a-fA-F])*(?:\.[0-9a-fA-F](?:_?[0-9a-fA-F])*)?|\.[0-9a-fA-F](?:_?[0-9a-fA-F])*)[pP]([+-]?[0-9](?:_?[0-9])*)$/;

// The float64 of a hexadecimal float's parts, or null when it is out of range.
function hexValue(sign, mantissa, exponent) {
  const [whole, frac = ''] = mantissa.replaceAll('_', '').split('.');
  const digits = BigInt(`0x${whole}${frac}` || '0x0');
  if (digits === 0n) return sign === '-' ? -0 : 0;
  const value = Number(digits) * 2 ** (Number(exponent.replaceAll('_', '')) - 4 * frac.length);
  return sign === '-' ? -value : value;
}

function parseError(text, why) {
  return builtinError('to_number', `strconv.ParseFloat: parsing ${JSON.stringify(text)}: ${why}`);
}

function fromString(text) {
  if (NON_FINITE.test(text)) throw operandTypeError('to_number', 1, text, 'valid number string');
  const hex = HEX.exec(text);
  let value;
  if (hex !== null) value = hexValue(hex[1], hex[2], hex[3]);
  else if (DECIMAL.test(text)) value = Number(text.replaceAll('_', ''));
  else throw parseError(text, 'invalid syntax');
  if (!Number.isFinite(value)) throw parseError(text, 'value out of range');
  if (isNumberText(text)) return num(text);
  return Object.is(value, -0) ? num('-0') : num(value);
}

function toNumber([value]) {
  if (isNumber(value)) return value;
  if (isBoolean(value)) return num(value ? 1n : 0n);
  if (value === null) return num(0n);
  if (isString(value)) return fromString(value);
  throw operandTypeError('to_number', 1, value, 'null', 'boolean', 'number', 'string');
}

// The base: the number's own text switched on, as OPA's builtinFormatInt does; anything but the four texts is
// the enum error, a non-number the type error.
function baseOf(value) {
  if (!isNumber(value)) throw operandTypeError('format_int', 2, value, 'number');
  switch (value.text) {
    case '2': return 2;
    case '8': return 8;
    case '10': return 10;
    case '16': return 16;
    default: throw operandEnumError('format_int', 2, '2', '8', '10', '16');
  }
}

// The integer part of `value`, truncated toward zero: exact for a plain integer text, else the 64-bit float
// reading truncated, as OPA's big.Float path does.
function truncated(value) {
  if (/^-?[0-9]+$/.test(value.text)) return BigInt(value.text);
  const f = parseFloat(value.text);
  const whole = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
  return f.neg ? -whole : whole;
}

function formatInt([value, base]) {
  if (!isNumber(value)) throw operandTypeError('format_int', 1, value, 'number');
  return truncated(value).toString(baseOf(base));
}

defineBuiltin('to_number', { fn: toNumber });
defineBuiltin('format_int', { fn: formatInt });
