// L041-to-number: to_number, format_int. Its row is in DESIGN.md "Leaves".
//
// to_number casts a null, boolean, number or string to a number: null and false are 0, true is 1,
// a number is itself, and a string is read as Go's strconv.ParseFloat reads it (decimal and
// hexadecimal floating point, a leading sign, underscores between digits as in a Go literal) and
// written back as OPA writes a float64. A string ParseFloat refuses is a builtin error in Go's
// words; one it reads as NaN or an infinity, in any casing, is a type error, since no Rego number
// holds those. A value out of float64 range is Go's range error, also a builtin error.
//
// format_int(x, base) writes the integer part of x (truncated towards zero, exact past 64 bits)
// in base 2, 8, 10 or 16, lower-case digits, a leading minus for a negative; any other base is
// refused as an enumeration of those four.

import { decimalOf, isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandEnumError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

const DECIMAL = /^[+-]?(?:[0-9](?:_?[0-9])*(?:\.(?:[0-9](?:_?[0-9])*)?)?|\.[0-9](?:_?[0-9])*)(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/;
const HEX = /^([+-]?)0[xX](?:([0-9a-fA-F](?:_?[0-9a-fA-F])*)(?:\.([0-9a-fA-F](?:_?[0-9a-fA-F])*)?)?|\.([0-9a-fA-F](?:_?[0-9a-fA-F])*))[pP]([+-]?[0-9](?:_?[0-9])*)$/;
const SPECIAL = /^[+-]?(?:inf(?:inity)?|nan)$/i;

/** Go's strconv.FormatFloat(f, 'g', -1, 64): shortest digits, exponent outside [-4, 6). */
function floatText(f) {
  if (f === 0) return '0';
  const sign = f < 0 ? '-' : '';
  const [mantissa, exponent] = Math.abs(f).toExponential().split('e');
  const digits = mantissa.replace('.', '').replace(/0+$/, '');
  const exp = Number(exponent);
  if (exp < -4 || exp >= 6) {
    const frac = digits.length > 1 ? `.${digits.slice(1)}` : '';
    const abs = Math.abs(exp);
    return `${sign}${digits[0]}${frac}e${exp < 0 ? '-' : '+'}${abs < 10 ? '0' : ''}${abs}`;
  }
  if (exp >= 0) {
    const whole = digits.slice(0, exp + 1).padEnd(exp + 1, '0');
    const frac = digits.slice(exp + 1);
    return `${sign}${whole}${frac === '' ? '' : `.${frac}`}`;
  }
  return `${sign}0.${'0'.repeat(-exp - 1)}${digits}`;
}

function parseError(text, why) {
  return builtinError('to_number', `strconv.ParseFloat: parsing ${JSON.stringify(text)}: ${why}`);
}

function stringToNumber(text) {
  if (SPECIAL.test(text)) {
    throw operandError('to_number', 1, 'must be a finite number but got floating-point number');
  }
  let f;
  const hex = HEX.exec(text);
  if (hex !== null) {
    const whole = (hex[2] ?? '').replaceAll('_', '');
    const frac = (hex[3] ?? hex[4] ?? '').replaceAll('_', '');
    const mantissa = BigInt(`0x${whole}${frac}` || '0x0');
    const shift = Number(hex[5].replaceAll('_', '')) - 4 * frac.length;
    f = Number(mantissa) * 2 ** shift;
    if (hex[1] === '-') f = -f;
  } else if (DECIMAL.test(text)) {
    f = Number(text.replaceAll('_', ''));
  } else {
    throw parseError(text, 'invalid syntax');
  }
  if (!Number.isFinite(f)) throw parseError(text, 'value out of range');
  if (f === 0 && /[1-9a-fA-F]/.test(text.replace(/^[+-]?0[xX]/, '').split(/[eEpP]/)[0])) {
    throw parseError(text, 'value out of range');
  }
  return num(floatText(f));
}

function toNumber(args) {
  const value = args[0];
  if (value === null || value === false) return num(0);
  if (value === true) return num(1);
  if (isNumber(value)) return value;
  if (typeof value === 'string') return stringToNumber(value);
  throw operandTypeError('to_number', 1, value, 'null', 'boolean', 'number', 'string');
}

function formatInt(args) {
  const value = args[0];
  if (!isNumber(value)) throw operandTypeError('format_int', 1, value, 'number');
  const baseValue = args[1];
  const base = isNumber(baseValue) && isInteger(baseValue) ? toBigInt(baseValue) : null;
  if (base === null || ![2n, 8n, 10n, 16n].includes(base)) {
    throw operandEnumError('format_int', 2, '2', '8', '10', '16');
  }
  const d = decimalOf(value);
  if (d.sign === 0 || d.exp <= 0n) return '0';
  if (d.exp > 1000000n) throw builtinError('format_int', 'number is too large');
  const exp = Number(d.exp);
  const whole = d.digits.slice(0, exp).padEnd(exp, '0');
  const magnitude = BigInt(whole);
  return `${d.sign < 0 ? '-' : ''}${magnitude.toString(Number(base))}`;
}

defineBuiltin('to_number', { fn: toNumber });
defineBuiltin('format_int', { fn: formatInt });
