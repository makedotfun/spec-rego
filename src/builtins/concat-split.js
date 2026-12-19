// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// concat joins an array or set of strings with a delimiter; a set is read in compare() order, as every
// enumeration in this program is (DESIGN.md "Values"), where OPA leaves a set's order open. split is Go's
// strings.Split: a non-empty delimiter cuts at every occurrence, keeping empty pieces at the ends and between
// adjacent delimiters, and splitting the empty string gives [""]; an empty delimiter cuts after every code
// point (Go's runes, never UTF-16 units, so a surrogate pair stays whole), and splitting the empty string
// that way gives []. strings.split_n splits the same way, then keeps the first n pieces for a positive n, the
// last |n| pieces for a negative n, and none for 0; keeping more pieces than the split made keeps them all.
// Its n is read as OPA's IntOperand reads an integer (util.Atoi64: digits with an optional sign, nothing but
// zeros after a decimal point, at most 19 characters after the sign, fitting an int64), so `2.0` is a count
// and `1e1`, `1.5` and a 20-character integer are not: each is refused as a floating-point number,
// `strings.split_n: operand 3 must be integer number but got floating-point number`.

import { operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

const MIN_INT = -(2n ** 63n);
const MAX_INT = 2n ** 63n - 1n;

function concat([delimiter, collection]) {
  operandOf('concat', 1, delimiter, 'string');
  operandOf('concat', 2, collection, 'array', 'set');
  const parts = [];
  for (const element of isArray(collection) ? collection : collection.values()) {
    if (typeof element !== 'string') throw operandElementError('concat', 2, collection, element, 'string');
    parts.push(element);
  }
  return parts.join(delimiter);
}

// Go's strings.Split(s, separator), as a plain JS array of pieces.
function splitParts(s, separator) {
  return separator === '' ? [...s] : s.split(separator);
}

function split([s, separator]) {
  operandOf('split', 1, s, 'string');
  operandOf('split', 2, separator, 'string');
  return arrayOf(splitParts(s, separator));
}

function splitN([s, separator, n]) {
  operandOf('strings.split_n', 1, s, 'string');
  operandOf('strings.split_n', 2, separator, 'string');
  operandOf('strings.split_n', 3, n, 'number');
  const spelled = /^(-?[0-9]+)(?:\.0+)?$/.exec(n.text);
  const count = spelled !== null && n.text.replace('-', '').length <= 19 ? BigInt(spelled[1]) : null;
  if (count === null || count < MIN_INT || count > MAX_INT) {
    throw operandError('strings.split_n', 3, 'must be integer number but got floating-point number');
  }
  const parts = splitParts(s, separator);
  if (count === 0n) return arrayOf();
  const keep = count > 0n ? count : -count;
  if (keep >= BigInt(parts.length)) return arrayOf(parts);
  return arrayOf(count > 0n ? parts.slice(0, Number(keep)) : parts.slice(parts.length - Number(keep)));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: splitN });
