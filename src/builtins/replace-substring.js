// L060-replace-substring: replace, strings.replace_n, substring.
// OPA's string replacement and slicing builtins (topdown/strings.go): replace matches Go's
// strings.ReplaceAll (rune-aware when old is empty); substring slices by Unicode code points;
// strings.replace_n performs Go's strings.NewReplacer single-pass left-to-right replacement.

import { isInteger, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

function intOperand(name, pos, raw) {
  const val = operandOf(name, pos, raw, 'number');
  if (!isInteger(val)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return toBigInt(val);
}

function builtinReplace([rawS, rawOld, rawNew]) {
  const s = operandOf('replace', 1, rawS, 'string');
  const oldStr = operandOf('replace', 2, rawOld, 'string');
  const newStr = operandOf('replace', 3, rawNew, 'string');
  if (oldStr === '') return newStr + Array.from(s).join(newStr) + (s.length > 0 ? newStr : '');
  return s.split(oldStr).join(newStr);
}

function builtinSubstring([rawS, rawStart, rawLen]) {
  const s = operandOf('substring', 1, rawS, 'string');
  const startBig = intOperand('substring', 2, rawStart);
  const lenBig = intOperand('substring', 3, rawLen);
  if (startBig < 0n) throw builtinError('substring', 'negative offset');
  const runes = Array.from(s);
  const total = BigInt(runes.length);
  if (startBig >= total) return '';
  const start = Number(startBig);
  if (lenBig < 0n) return runes.slice(start).join('');
  const endBig = startBig + lenBig;
  const end = endBig > total ? runes.length : Number(endBig);
  return runes.slice(start, end).join('');
}

function findMatch(s, pos, pairs) {
  for (let i = 0; i < pairs.length; i++) {
    const key = pairs[i][0];
    if (key.length > 0 && s.startsWith(key, pos)) return pairs[i];
  }
  return null;
}

function builtinReplaceN([rawPatterns, rawS]) {
  const obj = operandOf('strings.replace_n', 1, rawPatterns, 'object');
  const pairs = [];
  for (const [k, v] of obj.entries()) {
    if (!isString(k)) throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
    if (!isString(v)) throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
    pairs.push([k, v]);
  }
  const s = operandOf('strings.replace_n', 2, rawS, 'string');
  if (pairs.length === 0) return s;
  const emptyPair = pairs.find(([k]) => k === '');
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (emptyPair) out += emptyPair[1];
    const match = findMatch(s, i, pairs);
    if (match !== null) {
      out += match[1];
      i += match[0].length;
    } else {
      const ch = String.fromCodePoint(s.codePointAt(i));
      out += ch;
      i += ch.length;
    }
  }
  if (emptyPair) out += emptyPair[1];
  return out;
}

defineBuiltin('replace', { fn: builtinReplace });
defineBuiltin('strings.replace_n', { fn: builtinReplaceN });
defineBuiltin('substring', { fn: builtinSubstring });
