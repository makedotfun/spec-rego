// L055-concat-split: join a Rego collection or take fields from a literal split.
import { operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isSet, isString } from '../core/value.js';

function concat([delimiter, collection], { name }) {
  operandOf(name, 1, delimiter, 'string');
  operandOf(name, 2, collection, 'set', 'array');
  // RegoSet.values() already orders its elements by Rego's comparison.
  const fields = isSet(collection) ? collection.values() : collection;
  for (const field of fields) {
    if (!isString(field)) throw operandElementError(name, 2, collection, field, 'string');
  }
  return fields.join(delimiter);
}

// OPA's IntOperand checks the spelling as well as the signed 64-bit range.
// Its 19-character budget includes a decimal point and any trailing zeros.
function splitLimit(name, value) {
  const { text } = operandOf(name, 3, value, 'number');
  const width = text.length - (text.startsWith('-') ? 1 : 0);
  if (width <= 19 && /^-?\d+(?:\.0+)?$/.test(text)) {
    const n = BigInt(text.split('.')[0]);
    // An inexact conversion here would already exceed any JS string length.
    if (BigInt.asIntN(64, n) === n) return Number(n);
  }
  throw operandError(name, 3, 'must be integer number but got floating-point number');
}

function* firstCharacters(text, limit) {
  for (const character of text) {
    yield character;
    if (--limit === 0) return;
  }
}

function split([text, delimiter, amount], { name }) {
  operandOf(name, 1, text, 'string');
  operandOf(name, 2, delimiter, 'string');
  const limit = name === 'split' ? text.length + 1 : splitLimit(name, amount);
  if (limit === 0) return arrayOf();
  if (limit < 0) {
    // A suffix still uses left-to-right, non-overlapping delimiter matches.
    const fields = delimiter === '' ? [...text] : text.split(delimiter);
    return arrayOf(fields.slice(limit));
  }
  if (delimiter === '') return arrayOf(firstCharacters(text, limit));
  // JS split truncates its limit to uint32, so clamp before calling it.
  return arrayOf(text.split(delimiter, Math.min(limit, text.length + 1)));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: split });
