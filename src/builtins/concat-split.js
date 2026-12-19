// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// concat joins an array or set of strings with a separator; a set joins in OPA's sorted element
// order, as every set enumeration in this program does. split cuts a string at every occurrence of
// the delimiter, non-overlapping and left to right, as Go's strings.Split does: an empty delimiter
// cuts after every code point (never inside one), an empty string with a non-empty delimiter is one
// empty part, and both empty is no parts at all. strings.split_n keeps only the first n parts for a
// positive n, the last |n| parts for a negative n, and no parts for n = 0; its count must be an
// integer number, a floating-point one being an eval_type_error in OPA's words.

import { CODES, regoError } from '../core/errors.js';
import { toBigInt } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isSet, isString } from '../core/value.js';

// The string operand `pos` of `name`, or OPA's error for a value of another type.
function stringOperand(name, pos, value) {
  if (!isString(value)) throw operandTypeError(name, pos, value, 'string');
  return value;
}

// The parts of `text` cut at every `delim`, Go's strings.Split: see the header for the empty cases.
function splitParts(text, delim) {
  if (delim === '') return [...text];
  const parts = [];
  let start = 0;
  for (;;) {
    const at = text.indexOf(delim, start);
    if (at === -1) break;
    parts.push(text.slice(start, at));
    start = at + delim.length;
  }
  parts.push(text.slice(start));
  return parts;
}

function concat([sep, coll]) {
  stringOperand('concat', 1, sep);
  if (!isArray(coll) && !isSet(coll)) throw operandTypeError('concat', 2, coll, 'array', 'set');
  const items = isSet(coll) ? coll.values() : coll;
  for (const item of items) {
    if (!isString(item)) throw operandElementError('concat', 2, coll, item, 'string');
  }
  return items.join(sep);
}

function split([text, delim]) {
  stringOperand('split', 1, text);
  stringOperand('split', 2, delim);
  return arrayOf(splitParts(text, delim));
}

function splitN([text, delim, n]) {
  stringOperand('strings.split_n', 1, text);
  stringOperand('strings.split_n', 2, delim);
  if (!isNumber(n)) throw operandTypeError('strings.split_n', 3, n, 'number');
  const count = toBigInt(n);
  if (count === null) {
    throw regoError(
      CODES.evalType,
      'strings.split_n: operand 3 must be integer number but got floating-point number',
    );
  }
  const parts = splitParts(text, delim);
  if (count === 0n) return arrayOf([]);
  if (count > 0n) {
    const keep = count > BigInt(parts.length) ? parts.length : Number(count);
    return arrayOf(parts.slice(0, keep));
  }
  const keep = -count > BigInt(parts.length) ? parts.length : Number(-count);
  return arrayOf(parts.slice(parts.length - keep));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: splitN });
