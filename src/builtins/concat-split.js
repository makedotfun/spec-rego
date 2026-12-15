// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// concat joins an array or set of strings with a delimiter, in the collection's own order (a set in
// compare() order, as every enumeration in this program). split is Go's strings.Split: every
// occurrence of the delimiter separates, empty parts are kept, an empty delimiter splits into code
// points, and splitting the empty string by the empty delimiter gives no parts at all while any
// other delimiter gives one empty part.
//
// strings.split_n keeps only some of those parts: a positive n the first n parts, a negative n the
// last -n parts, and zero no parts — the rest are dropped, not folded into the last kept part, so
// strings.split_n("a.b.c.d", ".", 2) is ["a", "b"] and with -2 it is ["c", "d"]. Its count must be
// an integer number (1.0 is; 1.5 is a floating-point number and refused in those words).
//
// Wrong operand types are the core operand type error under the builtin's own name; whether an error
// stops the query or only leaves the call undefined is the evaluator's business.

import { isInteger, toBigInt } from '../core/number.js';
import { operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isSet, typeName } from '../core/value.js';

function concat(args) {
  const delimiter = operandOf('concat', 1, args[0], 'string');
  const collection = args[1];
  if (!isArray(collection) && !isSet(collection)) {
    throw operandError('concat', 2, `must be one of {array, set} but got ${typeName(collection)}`);
  }
  const parts = isArray(collection) ? collection : collection.values();
  for (const part of parts) {
    if (typeof part !== 'string') throw operandElementError('concat', 2, collection, part, 'string');
  }
  return parts.join(delimiter);
}

/** Go's strings.Split(s, delimiter) as an array of strings. */
function splitAll(s, delimiter) {
  if (delimiter === '') return s === '' ? [] : [...s];
  return s.split(delimiter);
}

function split(args) {
  const s = operandOf('split', 1, args[0], 'string');
  const delimiter = operandOf('split', 2, args[1], 'string');
  return arrayOf(splitAll(s, delimiter));
}

function splitN(args) {
  const s = operandOf('strings.split_n', 1, args[0], 'string');
  const delimiter = operandOf('strings.split_n', 2, args[1], 'string');
  const count = args[2];
  if (!isNumber(count)) {
    throw operandError('strings.split_n', 3, `must be integer number but got ${typeName(count)}`);
  }
  if (!isInteger(count)) {
    throw operandError('strings.split_n', 3, 'must be integer number but got floating-point number');
  }
  const n = toBigInt(count);
  const parts = splitAll(s, delimiter);
  if (n === null || n > BigInt(parts.length) || n < -BigInt(parts.length)) return arrayOf(parts);
  const keep = Number(n);
  return arrayOf(keep >= 0 ? parts.slice(0, keep) : parts.slice(keep));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: splitN });
