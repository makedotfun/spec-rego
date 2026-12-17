// L060-replace-substring: replace, strings.replace_n, substring.
// Matches OPA v1.23.0 (v1/topdown/strings.go: builtinReplace, builtinReplaceN, builtinSubstring).

import { isInteger, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isString } from '../core/value.js';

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

function replaceEmpty(text, replacement) {
  const chars = Array.from(text);
  if (chars.length === 0) return replacement;
  return `${replacement}${chars.join(replacement)}${replacement}`;
}

function replaceNonEmpty(text, oldStr, newStr) {
  if (!text.includes(oldStr)) return text;
  let out = '';
  let pos = 0;
  for (;;) {
    const idx = text.indexOf(oldStr, pos);
    if (idx < 0) return out + text.slice(pos);
    out += text.slice(pos, idx) + newStr;
    pos = idx + oldStr.length;
  }
}

function builtinReplace([s, oldStr, newStr]) {
  const text = operandOf('replace', 1, s, 'string');
  const old = operandOf('replace', 2, oldStr, 'string');
  const rep = operandOf('replace', 3, newStr, 'string');
  if (old === '') return replaceEmpty(text, rep);
  return replaceNonEmpty(text, old, rep);
}

function extractPatterns(obj) {
  const pairs = [];
  let emptyVal = null;
  for (const [k, v] of obj.entries()) {
    if (!isString(k)) throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
    if (!isString(v)) throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
    if (k === '') {
      if (emptyVal === null) emptyVal = v;
    } else {
      pairs.push([k, v]);
    }
  }
  return { pairs, emptyVal };
}

function findFirstMatch(text, pos, pairs) {
  for (let i = 0; i < pairs.length; i += 1) {
    if (text.startsWith(pairs[i][0], pos)) return pairs[i];
  }
  return null;
}

function applyReplacer(text, pairs, emptyVal) {
  if (pairs.length === 0) return emptyVal === null ? text : replaceEmpty(text, emptyVal);
  if (pairs.length === 1 && emptyVal === null) return replaceNonEmpty(text, pairs[0][0], pairs[0][1]);
  let out = '';
  let pos = 0;
  let ignoreEmpty = false;
  while (pos < text.length) {
    if (!ignoreEmpty && emptyVal !== null) {
      out += emptyVal;
      ignoreEmpty = true;
      continue;
    }
    const hit = findFirstMatch(text, pos, pairs);
    if (hit !== null) {
      out += hit[1];
      pos += hit[0].length;
    } else {
      const cp = text.codePointAt(pos);
      const step = cp > 0xffff ? 2 : 1;
      out += text.slice(pos, pos + step);
      pos += step;
    }
    ignoreEmpty = false;
  }
  if (!ignoreEmpty && emptyVal !== null) out += emptyVal;
  return out;
}

function builtinReplaceN([patterns, s]) {
  const obj = operandOf('strings.replace_n', 1, patterns, 'object');
  const text = operandOf('strings.replace_n', 2, s, 'string');
  const { pairs, emptyVal } = extractPatterns(obj);
  return applyReplacer(text, pairs, emptyVal);
}

function builtinSubstring([base, start, len]) {
  const text = operandOf('substring', 1, base, 'string');
  const startBig = intOperand('substring', 2, start);
  const lenBig = intOperand('substring', 3, len);
  if (startBig < 0n) throw builtinError('substring', 'negative offset');
  if (text === '') return '';
  const runes = Array.from(text);
  if (startBig >= BigInt(runes.length)) return '';
  const offset = Number(startBig);
  if (lenBig < 0n) return runes.slice(offset).join('');
  const maxTake = BigInt(runes.length - offset);
  const take = lenBig < maxTake ? Number(lenBig) : Number(maxTake);
  return runes.slice(offset, offset + take).join('');
}

defineBuiltin('replace', { fn: builtinReplace });
defineBuiltin('strings.replace_n', { fn: builtinReplaceN });
defineBuiltin('substring', { fn: builtinSubstring });
