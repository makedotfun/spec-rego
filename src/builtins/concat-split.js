// L055-concat-split: concat, split, strings.split_n.
// Matches OPA v1.23.0 (v1/topdown/strings.go: builtinConcat, builtinSplit, builtinSplitN).

import { isInteger, toBigInt } from '../core/number.js';
import { operandElementError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isSet, isString } from '../core/value.js';

const MAX_INT64 = 9223372036854775807n;
const MIN_INT64 = -9223372036854775808n;

function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  if (!isInteger(value)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  const big = toBigInt(value);
  if (big === null || big < MIN_INT64 || big > MAX_INT64) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return big;
}

function splitParts(text, delim) {
  if (delim === '') return Array.from(text);
  return text.split(delim);
}

function builtinConcat([sep, col]) {
  const joiner = operandOf('concat', 1, sep, 'string');
  let items;
  if (isArray(col)) items = col;
  else if (isSet(col)) items = col.values();
  else throw operandTypeError('concat', 2, col, 'set', 'array');

  const out = [];
  for (const item of items) {
    if (!isString(item)) throw operandElementError('concat', 2, col, item, 'string');
    out.push(item);
  }
  return out.join(joiner);
}

function builtinSplit([s, d]) {
  const text = operandOf('split', 1, s, 'string');
  const delim = operandOf('split', 2, d, 'string');
  return arrayOf(splitParts(text, delim));
}

function builtinSplitN([s, d, nVal]) {
  const text = operandOf('strings.split_n', 1, s, 'string');
  const delim = operandOf('strings.split_n', 2, d, 'string');
  const nBig = intOperand('strings.split_n', 3, nVal);
  if (nBig === 0n) return arrayOf([]);
  const parts = splitParts(text, delim);
  const lenBig = BigInt(parts.length);
  if (nBig > 0n) {
    const take = nBig < lenBig ? Number(nBig) : parts.length;
    return arrayOf(parts.slice(0, take));
  }
  const keep = -nBig < lenBig ? Number(-nBig) : parts.length;
  return arrayOf(parts.slice(parts.length - keep));
}

defineBuiltin('concat', { fn: builtinConcat });
defineBuiltin('split', { fn: builtinSplit });
defineBuiltin('strings.split_n', { fn: builtinSplitN });
