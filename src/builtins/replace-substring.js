// L060-replace-substring: `replace`, `strings.replace_n`, `substring`.

import { toBigInt } from '../core/number.js';
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { replaceByTrie } from './replace-substring/utf8.js';

const INT64_MIN = -9223372036854775808n;
const INT64_MAX = 9223372036854775807n;

function toInt64(n) {
  const bi = toBigInt(n);
  return bi !== null && bi >= INT64_MIN && bi <= INT64_MAX ? bi : null;
}

function replaceStr([s, oldStr, newStr]) {
  operandOf('replace', 1, s, 'string');
  operandOf('replace', 2, oldStr, 'string');
  operandOf('replace', 3, newStr, 'string');
  if (oldStr === '') return replaceByTrie(s, [['', newStr]]);
  return s.split(oldStr).join(newStr);
}

function replaceN([patterns, value]) {
  operandOf('strings.replace_n', 1, patterns, 'object');
  operandOf('strings.replace_n', 2, value, 'string');
  const pairs = [];
  for (const [k, v] of patterns.entries()) {
    if (!isString(k)) throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
    if (!isString(v)) throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
    pairs.push([k, v]);
  }
  if (pairs.length === 0) return value;
  return replaceByTrie(value, pairs);
}

function substringStr([value, offsetNum, lengthNum]) {
  operandOf('substring', 1, value, 'string');
  operandOf('substring', 2, offsetNum, 'number');
  operandOf('substring', 3, lengthNum, 'number');
  const offset = toInt64(offsetNum);
  if (offset === null) throw operandError('substring', 2, 'must be integer number but got floating-point number');
  const length = toInt64(lengthNum);
  if (length === null) throw operandError('substring', 3, 'must be integer number but got floating-point number');
  if (offset < 0n) throw builtinError('substring', 'negative offset');
  const runes = [...value];
  const total = BigInt(runes.length);
  if (offset >= total || length === 0n) return '';
  if (length < 0n) return runes.slice(Number(offset)).join('');
  const end = offset + length > total ? total : offset + length;
  return runes.slice(Number(offset), Number(end)).join('');
}

defineBuiltin('replace', { fn: replaceStr });
defineBuiltin('strings.replace_n', { fn: replaceN });
defineBuiltin('substring', { fn: substringStr });
