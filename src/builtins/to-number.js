// L041-to-number: to_number, format_int. Its row is in DESIGN.md "Leaves".
//
// to_number answers a number as itself, true as 1, false and null as 0, and a string as the number Go's
// strconv.ParseFloat reads it as: a decimal or hexadecimal float, underscores between digits as in a Go
// literal, its own text kept when that text is already a JSON number. "Inf", "Infinity" and "NaN" in any case,
// signed or not, are refused as a type error, as OPA refuses them since v1.0; a string ParseFloat cannot read,
// or one out of float64 range, is its error as an eval_builtin_error. Any other type is the operand type error
// over the four it takes.
//
// format_int writes the integer part of its number (truncated toward zero, exact at any size) in base 2, 8, 10
// or 16, a negative with its sign first; the base is read as OPA's builtins.IntOperand reads it, and any other
// base is the enum error.

import { decimalOf, isNumberText, num } from '../core/number.js';
import { builtinError, operandEnumError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isBoolean, isNumber, isString } from '../core/value.js';

const NON_FINITE = /^[+-]?(?:inf(?:inity)?|nan)$/i;
// Go's ParseFloat grammar: a decimal float, or a hexadecimal float with its p exponent, underscores between
// digits (or after the 0x) as in a Go literal.
const DECIMAL = /^[+-]?(?:[0-9](?:_?[0-9])*(?:\.(?:[0-9](?:_?[0-9])*)?)?|\.[0-9](?:_?[0-9])*)(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/;
const HEX = /^([+-]?)0[xX]([0-9a-fA-F](?:_?[0-9a-fA-F])*(?:\.[0-9a-fA-F](?:_?[0-9a-fA-F])*)?|\.[0-9a-fA-F](?:_?[0-9a-fA-F])*)[pP]([+-]?[0-9](?:_?[0-9])*)$/;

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
  if (NON_FINITE.test(text)) throw operandError('to_number', 1, 'must be a finite number');
  const hex = HEX.exec(text);
  let value;
  if (hex !== null) value = hexValue(hex[1], hex[2], hex[3]);
  else if (DECIMAL.test(text)) value = Number(text.replaceAll('_', ''));
  else throw parseError(text, 'invalid syntax');
  if (!Number.isFinite(value) || (value === 0 && /[1-9a-fA-F]/.test(text.replace(/^[+-]?0[xX]/, '').split(/[eEpP]/)[0]))) {
    throw parseError(text, 'value out of range');
  }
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

// The base: OPA's IntOperand reading of the number's text (digits, a sign, zeros after a decimal point, at most
// 19 characters after the sign, int64 range), or its type error.
function baseOf(value) {
  if (!isNumber(value)) throw operandTypeError('format_int', 2, value, 'number');
  const negative = value.text[0] === '-';
  const s = negative ? value.text.slice(1) : value.text;
  let past = false;
  let n = 0n;
  let ok = s.length > 0 && s.length <= 19;
  for (const ch of s) {
    if (ch === '.') {
      if (past) ok = false;
      past = true;
    } else if (ch < '0' || ch > '9') ok = false;
    else if (past) {
      if (ch !== '0') ok = false;
    } else n = BigInt.asIntN(64, n * 10n + BigInt(ch.charCodeAt(0) - 48));
  }
  if (!negative && n < 0n) ok = false;
  if (negative) {
    n = BigInt.asIntN(64, -n);
    if (n > 0n) ok = false;
  }
  if (!ok) throw operandError('format_int', 2, 'must be integer number but got floating-point number');
  if (![2n, 8n, 10n, 16n].includes(n)) throw operandEnumError('format_int', 2, '2', '8', '10', '16');
  return Number(n);
}

// The integer part of `value`, truncated toward zero, exactly.
function truncated(value) {
  const { sign, digits, exp } = decimalOf(value);
  if (sign === 0 || exp <= 0n) return 0n;
  const whole = exp >= BigInt(digits.length)
    ? BigInt(digits) * 10n ** (exp - BigInt(digits.length))
    : BigInt(digits.slice(0, Number(exp)));
  return BigInt(sign) * whole;
}

function formatInt([value, base]) {
  if (!isNumber(value)) throw operandTypeError('format_int', 1, value, 'number');
  return truncated(value).toString(baseOf(base));
}

defineBuiltin('to_number', { fn: toNumber });
defineBuiltin('format_int', { fn: formatInt });
