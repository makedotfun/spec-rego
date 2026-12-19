// L060-replace-substring: replace, strings.replace_n, substring. Its row is in DESIGN.md "Leaves".
//
// replace is Go's strings.ReplaceAll: non-overlapping matches left to right, the empty search string
// matching before every code point and at the end. strings.replace_n takes a pattern object of
// string-to-string replacements and scans the target once, left to right: at each position the patterns
// are tried in the object's key order and the first that matches wins (so with {"f": "x", "foo": "xxx"}
// "foobar" becomes "xoobar", never the longer match), the replacement is emitted without being
// re-scanned, and the scan continues after the matched text. The empty pattern matches at every position
// including the end, before any other pattern at that position, and then the other patterns still get
// their turn there. A pattern object with a non-string key or value is refused in OPA's words.
// substring counts code points: a negative offset is a builtin error, an offset past the end is the
// empty string, a negative length takes the rest, and a length past the end is clamped. Its indices are
// read as OPA's IntOperand reads an integer (util.Atoi64: digits, zeros after a decimal point allowed,
// fitting an int64), anything else refused as a floating-point number. A wrong operand type is
// eval_type_error; strict mode raises these errors, non-strict leaves the call undefined.

import { builtinError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isObject, isString } from '../core/value.js';

function replace([s, old, replacement]) {
  operandOf('replace', 1, s, 'string');
  operandOf('replace', 2, old, 'string');
  operandOf('replace', 3, replacement, 'string');
  if (old === '') return replacement + [...s].map((ch) => ch + replacement).join('');
  return s.split(old).join(replacement);
}

function replaceN([patterns, s]) {
  if (!isObject(patterns)) throw operandTypeError('strings.replace_n', 1, patterns, 'object');
  const pairs = [];
  for (const [key, value] of patterns.entries()) {
    if (!isString(key)) throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
    if (!isString(value)) throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
    pairs.push([key, value]);
  }
  operandOf('strings.replace_n', 2, s, 'string');
  let out = '';
  let i = 0;
  let emptyUsed = false;
  while (i <= s.length) {
    let matched = false;
    for (const [key, value] of pairs) {
      if (key === '' ? emptyUsed : !s.startsWith(key, i)) continue;
      out += value;
      if (key === '') emptyUsed = true;
      else { i += key.length; emptyUsed = false; }
      matched = true;
      break;
    }
    if (matched) continue;
    if (i >= s.length) break;
    const ch = String.fromCodePoint(s.codePointAt(i));
    out += ch;
    i += ch.length;
    emptyUsed = false;
  }
  return out;
}

// The index operand at `pos` as a bigint, or the eval_type_error OPA's IntOperand raises for it.
function intOperand(pos, value) {
  if (!isNumber(value)) throw operandTypeError('substring', pos, value, 'number');
  const m = /^(-?)([0-9]+)(?:\.0+)?$/.exec(value.text);
  const fail = () => {
    throw operandError('substring', pos, 'must be integer number but got floating-point number');
  };
  if (m === null || value.text.length - m[1].length > 19) fail();
  let n = BigInt.asIntN(64, BigInt(m[2]));
  if (m[1] === '-') n = BigInt.asIntN(64, -n);
  if (m[1] === '-' ? n > 0n : n < 0n) fail();
  return n;
}

function substring([s, start, length]) {
  operandOf('substring', 1, s, 'string');
  const from = intOperand(2, start);
  const count = intOperand(3, length);
  if (from < 0n) throw builtinError('substring', 'negative offset');
  const chars = [...s];
  if (from >= BigInt(chars.length)) return '';
  const begin = Number(from);
  if (count < 0n) return chars.slice(begin).join('');
  const end = count > BigInt(chars.length) ? chars.length : begin + Number(count);
  return chars.slice(begin, end).join('');
}

defineBuiltin('replace', { fn: replace });
defineBuiltin('strings.replace_n', { fn: replaceN });
defineBuiltin('substring', { fn: substring });
