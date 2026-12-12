// L060-replace-substring: replace, strings.replace_n, substring.
import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandError, builtinError } from '../core/operands.js';
import { isInteger, toBigInt } from '../core/number.js';

function integerOperand(name, pos, v) {
  operandOf(name, pos, v, 'number');
  if (!isInteger(v)) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return toBigInt(v); // null when beyond exact range: magnitude dwarfs any string
}

defineBuiltin('replace', {
  fn: ([s, old, replacement]) => {
    operandOf('replace', 1, s, 'string');
    operandOf('replace', 2, old, 'string');
    operandOf('replace', 3, replacement, 'string');
    if (old !== '') return s.split(old).join(replacement);
    let out = replacement;
    for (const ch of s) out += ch + replacement;
    return out;
  },
});

defineBuiltin('strings.replace_n', {
  fn: ([patterns, s]) => {
    operandOf('strings.replace_n', 1, patterns, 'object');
    operandOf('strings.replace_n', 2, s, 'string');
    const pairs = [];
    for (const [k, v] of patterns.entries()) {
      if (typeof k !== 'string') {
        throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
      }
      if (typeof v !== 'string') {
        throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
      }
      pairs.push([k, v]);
    }
    const empty = pairs.find(([k]) => k === '');
    const rest = pairs.filter(([k]) => k !== '');
    let out = '';
    let i = 0;
    while (i < s.length) {
      if (empty) out += empty[1];
      const hit = rest.find(([k]) => s.startsWith(k, i));
      if (hit) {
        out += hit[1];
        i += hit[0].length;
      } else {
        const ch = String.fromCodePoint(s.codePointAt(i));
        out += ch;
        i += ch.length;
      }
    }
    if (empty) out += empty[1];
    return out;
  },
});

defineBuiltin('substring', {
  fn: ([s, offset, length]) => {
    operandOf('substring', 1, s, 'string');
    const off = integerOperand('substring', 2, offset);
    const len = integerOperand('substring', 3, length);
    if (off !== null && off < 0n) throw builtinError('substring', 'negative offset');
    if (off === null) {
      // Beyond exact range: sign is in the text; a huge positive offset is past the end.
      if (offset.text.startsWith('-')) throw builtinError('substring', 'negative offset');
      return '';
    }
    const chars = [...s];
    if (off >= BigInt(chars.length)) return '';
    const start = Number(off);
    if (len === null) return chars.slice(start).join('');
    if (len < 0n) return chars.slice(start).join('');
    const end = len >= BigInt(chars.length) ? chars.length : start + Number(len);
    return chars.slice(start, end).join('');
  },
});
