// L059-search: contains, indexof, indexof_n, strings.count (code point indices). Its row is in DESIGN.md
// "Leaves".
//
// contains(s, substr) is Go's strings.Contains, so the empty substring is contained in every string.
// indexof(s, substr) is the index of the first occurrence and indexof_n(s, substr) the indices of every
// non-overlapping occurrence, both counted in code points as Go counts runes, never UTF-16 units: a character
// past the BMP before the match advances the index by one. indexof answers -1 and indexof_n [] when there is
// no occurrence, and both refuse the empty search string with eval_builtin_error (`indexof: empty search
// character`). strings.count(s, substr) is Go's strings.Count: the non-overlapping occurrences, with the
// empty substring counted once before, between and after every code point (count("dummy", "") is 6 and
// count("", "") is 1). A non-string operand is eval_type_error; strict mode raises these errors, non-strict
// mode leaves the call undefined (DESIGN.md "Builtin errors").

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

function operands(name, [s, substr]) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, substr, 'string');
  return [s, substr];
}

// The count of `s`'s code points: a code point past the BMP takes two UTF-16 units, every other one.
function codePoints(s) {
  let n = 0;
  for (let i = 0; i < s.length; i += s.codePointAt(i) > 0xffff ? 2 : 1) n += 1;
  return n;
}

// The code point index of every non-overlapping occurrence of `substr` (never empty) in `s`, in order. The
// scan itself is over UTF-16 units (String.indexOf), carrying the code point index of the scan position.
function occurrences(s, substr) {
  const indices = [];
  const width = codePoints(substr);
  let pos = 0;
  let index = 0;
  for (;;) {
    const at = s.indexOf(substr, pos);
    if (at === -1) return indices;
    index += codePoints(s.slice(pos, at));
    indices.push(index);
    pos = at + substr.length;
    index += width;
  }
}

function contains(args) {
  const [s, substr] = operands('contains', args);
  return s.includes(substr);
}

function indexOf(args) {
  const [s, substr] = operands('indexof', args);
  if (substr === '') throw builtinError('indexof', 'empty search character');
  const [first] = occurrences(s, substr);
  return num(BigInt(first ?? -1));
}

function indexOfN(args) {
  const [s, substr] = operands('indexof_n', args);
  if (substr === '') throw builtinError('indexof_n', 'empty search character');
  return arrayOf(occurrences(s, substr).map((index) => num(BigInt(index))));
}

function count(args) {
  const [s, substr] = operands('strings.count', args);
  if (substr === '') return num(BigInt(codePoints(s) + 1));
  return num(BigInt(occurrences(s, substr).length));
}

defineBuiltin('contains', { fn: contains });
defineBuiltin('indexof', { fn: indexOf });
defineBuiltin('indexof_n', { fn: indexOfN });
defineBuiltin('strings.count', { fn: count });
