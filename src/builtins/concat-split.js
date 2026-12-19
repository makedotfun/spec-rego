// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// concat(delimiter, collection) joins the strings of an array or set (a set in compare() order) with the
// delimiter. split(s, delimiter) is Go's strings.Split: every piece, an empty delimiter splitting after each
// code point. strings.split_n(s, delimiter, n) splits the same way and keeps the first n pieces, or the last
// |n| pieces when n is negative, and none when n is 0. Operand errors are OPA's words, through operands.js;
// a non-integer n is `strings.split_n: operand 3 must be integer number but got floating-point number`.

import { operandElementError, operandError, operandOf } from '../core/operands.js';
import { isInteger, toBigInt } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isString, typeName } from '../core/value.js';

function concat([delimiter, collection]) {
  operandOf('concat', 1, delimiter, 'string');
  operandOf('concat', 2, collection, 'set', 'array');
  const items = isArray(collection) ? collection : collection.values();
  for (const item of items) {
    if (!isString(item)) throw operandElementError('concat', 2, collection, item, 'string');
  }
  return items.join(delimiter);
}

function splitText(s, delimiter) {
  if (delimiter === '') return [...s];
  return s.split(delimiter);
}

function split([s, delimiter]) {
  operandOf('split', 1, s, 'string');
  operandOf('split', 2, delimiter, 'string');
  return arrayOf(splitText(s, delimiter));
}

function splitN([s, delimiter, n]) {
  operandOf('strings.split_n', 1, s, 'string');
  operandOf('strings.split_n', 2, delimiter, 'string');
  if (!isNumber(n)) {
    throw operandError('strings.split_n', 3, `must be integer but got ${typeName(n)}`);
  }
  if (!isInteger(n)) {
    throw operandError('strings.split_n', 3, 'must be integer number but got floating-point number');
  }
  const parts = splitText(s, delimiter);
  const count = toBigInt(n);
  if (count >= 0n) return arrayOf(parts.slice(0, count > BigInt(parts.length) ? parts.length : Number(count)));
  const keep = -count > BigInt(parts.length) ? parts.length : Number(-count);
  return arrayOf(parts.slice(parts.length - keep));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: splitN });
