// L041-to-number: to_number, format_int. Its row is in DESIGN.md "Leaves".
//
// OPA's to_number (topdown/builtins.go: builtinToNumber) converts null to 0, false to 0, true to 1, a number to
// itself, and a string by strconv.ParseFloat(_, 64), answering the float64 printed with
// strconv.FormatFloat(_, 'f', -1, 64): to_number("-42.0") is -42, to_number("1e21") is 1000000000000000000000
// and a 30-digit integer string answers its nearest double, digits past float64's precision lost. ParseFloat's
// grammar is Go's, not JSON's: a leading sign, ".5" and "5.", underscores between digits as in Go literals,
// and hexadecimal floats with a p exponent ("0x1p4" is 16) all parse, while spaces, "0x10" and "" do not. A
// string ParseFloat refuses is eval_builtin_error
// `to_number: strconv.ParseFloat: parsing "broken": invalid syntax`, and one past float64's range is the same
// error with `value out of range`; one too small reads as zero. The strings ParseFloat reads as NaN or an
// infinity ("nan", "-inf", "Infinity", any case) are refused as eval_type_error
// `to_number: operand 1 must be one of {null, boolean, number, string} but got string`, as is any other
// operand type, with its own type named.
//
// OPA's format_int (builtinFormatInt) is the opposite precision: the number is truncated towards zero exactly,
// at any size, and printed in base 2, 8, 10 or 16, lowercase, with a leading - for negatives:
// format_int(15.5, 16) is "f", format_int(-15.5, 16) is "-f" and format_int(18446744073709551617, 16) is
// "10000000000000001". Operands are checked left to right: a non-number is eval_type_error
// `format_int: operand 1 must be number but got <type>`, and a base that is not one of the four (a
// floating-point base included; 16.0 is 16) is eval_type_error
// `format_int: operand 2 must be one of {2, 8, 10, 16}`.

import { decimalOf, num, toBigInt } from '../core/number.js';
import { builtinError, operandEnumError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isString } from '../core/value.js';

// Go's strconv.Quote of a string, as ParseFloat's error message carries it.
function goQuote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (cp < 0x20 || cp === 0x7f) out += `\\x${cp.toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return `${out}"`;
}

const parseError = (s, why) => builtinError('to_number', `strconv.ParseFloat: parsing ${goQuote(s)}: ${why}`);

// A float64 as FormatFloat(_, 'f', -1, 64) prints it: shortest digits, never an exponent, -0 keeping its sign.
function formatFloatF(f) {
  if (Object.is(f, -0)) return '-0';
  const s = String(f);
  const e = s.indexOf('e');
  if (e === -1) return s;
  const mantissa = s.slice(0, e);
  const exp = Number(s.slice(e + 1));
  const neg = mantissa.startsWith('-');
  const unsigned = neg ? mantissa.slice(1) : mantissa;
  const digits = unsigned.replace('.', '');
  const point = (unsigned.indexOf('.') === -1 ? unsigned.length : unsigned.indexOf('.')) + exp;
  let text;
  if (point <= 0) text = `0.${'0'.repeat(-point)}${digits}`;
  else if (point >= digits.length) text = digits + '0'.repeat(point - digits.length);
  else text = `${digits.slice(0, point)}.${digits.slice(point)}`;
  return neg ? `-${text}` : text;
}

// Whether every underscore sits where a Go float literal allows one: between digits, or after the 0x prefix.
const underscoresOk = (s) => !/(?:^|[^0-9a-fA-FxX])_|_(?:$|[^0-9a-fA-F])/.test(s);

const DECIMAL = /^[+-]?(?:[0-9][0-9_]*(?:\.[0-9_]*)?|\.[0-9][0-9_]*)(?:[eE][+-]?[0-9][0-9_]*)?$/;
const HEX = /^([+-]?)0[xX](?:([0-9a-fA-F][0-9a-fA-F_]*)(?:\.([0-9a-fA-F_]*))?|\.([0-9a-fA-F][0-9a-fA-F_]*))[pP]([+-]?[0-9][0-9_]*)$/;

// The float64 of a hexadecimal float's parts, correctly rounded, or null past float64's range.
function hexFloat(sign, intPart, fracPart, expText) {
  const frac = (fracPart ?? '').replaceAll('_', '');
  const mantissa = BigInt(`0x${(intPart ?? '').replaceAll('_', '')}${frac}` || '0x0');
  if (mantissa === 0n) return sign === '-' ? -0 : 0;
  const exp2 = BigInt(expText.replaceAll('_', '')) - BigInt(4 * frac.length);
  const width = BigInt(mantissa.toString(2).length);
  if (exp2 + width > 1025n) return null;
  if (exp2 + width < -1074n) return sign === '-' ? -0 : 0;
  let value;
  if (exp2 >= 0n) value = Number(mantissa << exp2);
  else value = Number(`${mantissa * 5n ** -exp2}e${exp2}`);
  if (!Number.isFinite(value)) return null;
  return sign === '-' ? -value : value;
}

function numberFromString(s) {
  if (/^[+-]?(?:inf(?:inity)?|nan)$/i.test(s)) {
    throw operandTypeError('to_number', 1, s, 'null', 'boolean', 'number', 'string');
  }
  let value;
  const hex = HEX.exec(s);
  if (hex !== null && underscoresOk(s)) {
    value = hexFloat(hex[1], hex[2] ?? '', hex[3] ?? hex[4], hex[5]);
    if (value === null) throw parseError(s, 'value out of range');
  } else if (DECIMAL.test(s) && underscoresOk(s)) {
    value = Number(s.replaceAll('_', ''));
    if (!Number.isFinite(value)) throw parseError(s, 'value out of range');
  } else {
    throw parseError(s, 'invalid syntax');
  }
  return num(formatFloatF(value));
}

function toNumber([value]) {
  if (value === null || value === false) return num(0);
  if (value === true) return num(1);
  if (isNumber(value)) return value;
  if (isString(value)) return numberFromString(value);
  throw operandTypeError('to_number', 1, value, 'null', 'boolean', 'number', 'string');
}

function formatInt([value, baseValue]) {
  if (!isNumber(value)) throw operandTypeError('format_int', 1, value, 'number');
  if (!isNumber(baseValue)) throw operandTypeError('format_int', 2, baseValue, 'number');
  const base = toBigInt(baseValue);
  if (base === null || (base !== 2n && base !== 8n && base !== 10n && base !== 16n)) {
    throw operandEnumError('format_int', 2, '2', '8', '10', '16');
  }
  const d = decimalOf(value);
  if (d.sign === 0 || d.exp <= 0n) return '0';
  // Truncation towards zero: the integer part's digits, padded or cut from the significant digits.
  const digits = BigInt(d.digits.length) <= d.exp
    ? d.digits + '0'.repeat(Number(d.exp) - d.digits.length)
    : d.digits.slice(0, Number(d.exp));
  return (BigInt(d.sign) * BigInt(digits)).toString(Number(base));
}

defineBuiltin('to_number', { fn: toNumber });
defineBuiltin('format_int', { fn: formatInt });
