// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// concat(sep, xs) joins an array or set of strings with `sep`: OPA's builtinConcat, which refuses a wrong separator
// type as operand 1, an item that is not a string as operand 2, and another collection type as operand 2. The join of
// an empty collection is ""; a set is joined in OPA's compare() order.
//
// split(text, delim) answers Go's strings.Split(text, delim) as an array, but OPA returns the text itself as a
// one-element array when it does not contain the delimiter, and an empty delimiter splits into UTF-8 code points.
//
// strings.split_n(text, delim, n) is Go's strings.SplitN when n >= 0 (at most n parts, the last holding the rest),
// and Go's strings.Split with the first len(parts)+n dropped when n < 0. A non-integer n is
// "strings.split_n: operand 3 must be integer number but got floating-point number".

import { defineBuiltin } from '../core/registry.js';
import { isInteger, toBigInt } from '../core/number.js';
import { operandElementError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { arrayOf, isSet, isString } from '../core/value.js';

const INT64_MIN = BigInt('-9223372036854775808');
const INT64_MAX = BigInt('9223372036854775807');

/** The strings of an array or set operand 2, as concat's element check reads them. */
function stringItems(collection) {
  const items = isSet(collection) ? collection.values() : collection;
  const out = [];
  for (const item of items) {
    if (!isString(item)) throw operandElementError('concat', 2, collection, item, 'string');
    out.push(item);
  }
  return out;
}

function concat([separator, collection]) {
  operandOf('concat', 1, separator, 'string');
  if (!isSet(collection) && !Array.isArray(collection)) {
    throw operandTypeError('concat', 2, collection, 'set', 'array');
  }
  return stringItems(collection).join(separator);
}

/** Go's strings.Split on UTF-8 code points (an empty delimiter is one point per element); [] for "". */
function splitPoints(text) {
  return text === '' ? [] : Array.from(text);
}

/** Go's strings.SplitN(text, delim, n+1), then OPA keeps only its first n parts (the remainder is dropped). */
function splitN(text, delimiter, n) {
  const parts = delimiter === '' ? splitPoints(text) : text.split(delimiter);
  const limit = n + 1;
  const head = limit >= parts.length ? parts : [...parts.slice(0, limit - 1), parts.slice(limit - 1).join(delimiter)];
  return head.slice(0, n);
}

/** Go's strings.Split(text, delim) with its first len(parts)+n dropped (a negative n from split_n). */
function splitTail(text, delimiter, n) {
  const parts = delimiter === '' ? splitPoints(text) : text.split(delimiter);
  return parts.slice(Math.max(parts.length + n, 0));
}

/** n as a JS integer through OPA's int64 operand: 1.0 is an int, 1.5 or an out-of-int64 value is the float error. */
function splitLimit(n) {
  if (!isInteger(n)) throw operandError('strings.split_n', 3, 'must be integer number but got floating-point number');
  const value = toBigInt(n);
  if (value === null || value < INT64_MIN || value > INT64_MAX) {
    throw operandError('strings.split_n', 3, 'must be integer number but got floating-point number');
  }
  return Number(value);
}

function split([text, delimiter]) {
  operandOf('split', 1, text, 'string');
  operandOf('split', 2, delimiter, 'string');
  if (!text.includes(delimiter)) return arrayOf([text]);
  return arrayOf(delimiter === '' ? splitPoints(text) : text.split(delimiter));
}

function splitNAnd([text, delimiter, n]) {
  operandOf('strings.split_n', 1, text, 'string');
  operandOf('strings.split_n', 2, delimiter, 'string');
  const limit = splitLimit(operandOf('strings.split_n', 3, n, 'number'));
  return arrayOf(limit >= 0 ? splitN(text, delimiter, limit) : splitTail(text, delimiter, limit));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: splitNAnd });
