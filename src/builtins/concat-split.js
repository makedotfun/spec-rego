// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/strings.go (builtinConcat, builtinSplit, builtinSplitN) and v1/topdown/builtins (IntOperand);
// Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). concat joins an array or set of
// strings (the type error names {set, array}); split on "" splits into Unicode code points, and split("", "")
// answers the empty array; strings.split_n keeps the first n parts for n >= 0 and the last -n parts for n < 0.

import { operandElementError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isSet, isString } from '../core/value.js';

/** util.Atoi64 over a number's text: the signed 64-bit integer, or null (Go's IntOperand refusal). */
function atoi64(text) {
  const m = /^([+-]?)([0-9]*)(?:\.(0*))?$/.exec(text);
  if (m === null) return null;
  const sLen = text.length - m[1].length;
  if (sLen === 0 || sLen > 19) return null;
  const mag = m[2] === '' ? 0n : BigInt(m[2]);
  const negative = m[1] === '-';
  const limit = negative ? 2n ** 63n : 2n ** 63n - 1n;
  if (mag > limit) return null;
  return negative ? -mag : mag;
}

function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const parsed = atoi64(value.text);
  if (parsed !== null) return parsed;
  throw operandError(name, pos, 'must be integer number but got floating-point number');
}

/** Go's strings.Split: "" as delimiter splits into code points (an empty text has no parts). */
function goSplit(text, delim) {
  if (delim === '') return Array.from(text);
  return text.split(delim);
}

function concat([sep, collection]) {
  if (!isString(sep)) throw operandTypeError('concat', 1, sep, 'string');
  if (!isArray(collection) && !isSet(collection)) throw operandTypeError('concat', 2, collection, 'set', 'array');
  if (collection.length === 0 || (isSet(collection) && collection.size === 0)) return '';
  const parts = [];
  const items = isArray(collection) ? collection : collection.values();
  for (const item of items) {
    if (!isString(item)) throw operandElementError('concat', 2, collection, item, 'string');
    parts.push(item);
  }
  return parts.join(sep);
}

function split([text, delim]) {
  if (!isString(text)) throw operandTypeError('split', 1, text, 'string');
  if (!isString(delim)) throw operandTypeError('split', 2, delim, 'string');
  if (!text.includes(delim)) return arrayOf([text]);
  return arrayOf(goSplit(text, delim));
}

function splitN([text, delim, countValue]) {
  if (!isString(text)) throw operandTypeError('strings.split_n', 1, text, 'string');
  if (!isString(delim)) throw operandTypeError('strings.split_n', 2, delim, 'string');
  const n = intOperand('strings.split_n', 3, countValue);
  const parts = goSplit(text, delim);
  if (n < 0n) {
    const start = BigInt(parts.length) + n;
    return arrayOf(start <= 0n ? parts : parts.slice(Number(start)));
  }
  return arrayOf(n >= BigInt(parts.length) ? parts : parts.slice(0, Number(n)));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: splitN });
