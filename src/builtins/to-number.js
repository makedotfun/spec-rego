// L041-to-number: to_number, format_int. Its row is in DESIGN.md "Leaves".
//
// to_number (topdown/casts.go): null is 0, a boolean 1 or 0, a number itself. A string named inf, infinity or nan
// (any case, after any leading `+` and `-`) is a type error; any other must be read by Go's strconv.ParseFloat (its
// error is the builtin error, `strconv.ParseFloat: parsing "<text>": invalid syntax` or `value out of range`), and
// then pass ast.NumberChecked: a text with an `e` or `E` whose exponent is not plainly small must have a binary
// exponent within 1e5 (`invalid number: number too big`). The number is the text itself.
//
// format_int (topdown/strings.go): the base is the number text 2, 8, 10 or 16, exactly. An integer literal is
// written exactly in the base; any other number is read as a 64-bit big.Float and truncated toward zero first.

import { quote } from '../core/text.js';
import { isNumberText, num } from '../core/number.js';
import { builtinError, operandEnumError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isBoolean, isNumber, isString } from '../core/value.js';
import { parseFloat } from './arith/bigfloat.js';
import { binaryExponent, jsonText, overflows, readGoFloat } from './to-number/parse-float.js';

const MAX_NUMBER_EXP = 100000;
const SPECIALS = new Set(['inf', 'infinity', 'nan']);

// strings.ToLower as far as it can reach these ASCII words: ASCII letters, and U+0130 to i.
const lowerWord = (s) => s.replace(/[A-Zİ]/g, (c) => (c === 'İ' ? 'i' : c.toLowerCase()));

// smallExponent: strconv.Atoi reads the text after the marker at i, and i + |exp| <= MAX_NUMBER_EXP / 4.
function smallExponent(s, i) {
  const rest = s.slice(i + 1);
  if (!/^[+-]?[0-9]+$/.test(rest)) return false;
  const exp = BigInt(rest);
  if (exp > 2n ** 63n - 1n || exp < -(2n ** 63n)) return false;
  const abs = exp < 0n ? -exp : exp;
  return BigInt(i) + abs <= BigInt(MAX_NUMBER_EXP / 4);
}

function parseNumberString(s) {
  const name = 'to_number';
  if (SPECIALS.has(lowerWord(s.replace(/^[+-]+/, '')))) {
    throw operandTypeError(name, 1, s, 'valid number string');
  }
  const f = readGoFloat(s);
  if (f === null) throw builtinError(name, `strconv.ParseFloat: parsing ${quote(s)}: invalid syntax`);
  if (overflows(f)) throw builtinError(name, `strconv.ParseFloat: parsing ${quote(s)}: value out of range`);
  const marker = s.search(/[eE]/);
  if (marker >= 0 && !smallExponent(s, marker) && Math.abs(binaryExponent(f)) > MAX_NUMBER_EXP) {
    throw builtinError(name, 'invalid number: number too big');
  }
  return num(isNumberText(s) ? s : jsonText(f));
}

function toNumber([x]) {
  if (x === null) return num('0');
  if (isBoolean(x)) return num(x ? '1' : '0');
  if (isNumber(x)) return x;
  if (isString(x)) return parseNumberString(x);
  throw operandTypeError('to_number', 1, x, 'null', 'boolean', 'number', 'string');
}

const RADIX = { 2: 2, 8: 8, 10: 10, 16: 16 };

// big.Float Int: the 64-bit float of `text` truncated toward zero.
function truncated(text) {
  const f = parseFloat(text);
  const mag = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
  return f.neg ? -mag : mag;
}

function formatInt([x, base]) {
  if (!isNumber(x)) throw operandTypeError('format_int', 1, x, 'number');
  if (!isNumber(base)) throw operandTypeError('format_int', 2, base, 'number');
  const radix = Object.hasOwn(RADIX, base.text) ? RADIX[base.text] : undefined;
  if (radix === undefined) throw operandEnumError('format_int', 2, '2', '8', '10', '16');
  const i = /^[+-]?[0-9]+$/.test(x.text) ? BigInt(x.text) : truncated(x.text);
  return i.toString(radix);
}

defineBuiltin('to_number', { fn: toNumber });
defineBuiltin('format_int', { fn: formatInt });
