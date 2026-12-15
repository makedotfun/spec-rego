// L060-replace-substring: replace, strings.replace_n, substring. Semantics are OPA v1.23.0's, which
// are Go's: replace is strings.ReplaceAll (every non-overlapping occurrence, left to right; an empty
// search string matches before every code point and at the end), strings.replace_n is a
// strings.NewReplacer fed the pattern object's pairs in OPA's key order, so at each position the
// first pattern in that order that matches wins (not the longest: {"f": "x", "foo": "xxx"} turns
// "foobar" into "xoobar"), replaced text is never re-scanned, and an empty pattern inserts its
// replacement at every position, before a pattern that also matches there and at the end.
// substring counts code points: a negative start is the builtin error "negative offset", a start
// past the end gives "", a negative length (any, not only -1) gives the remainder, and a length
// past the end is clamped. A fractional start or length is not an error: the call is undefined,
// as OPA's NumberToInt conversion failing leaves it. Wrong operand types are the operand type
// error in OPA's words, except a pattern object holding a non-string key or value, which OPA
// refuses in its own words; whether an error stops the query or only leaves the call undefined is
// the evaluator's business.

import { decimalOf, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

// The width in code units of the code point at `i` in `s`.
const widthAt = (s, i) => (s.codePointAt(i) > 0xffff ? 2 : 1);

function replace([s, old, replacement]) {
  operandOf('replace', 1, s, 'string');
  operandOf('replace', 2, old, 'string');
  operandOf('replace', 3, replacement, 'string');
  if (old === '') {
    let out = replacement;
    for (const ch of s) out += ch + replacement;
    return out;
  }
  let out = '';
  let i = 0;
  for (;;) {
    const at = s.indexOf(old, i);
    if (at === -1) return out + s.slice(i);
    out += s.slice(i, at) + replacement;
    i = at + old.length;
  }
}

function replaceN([patterns, s]) {
  const name = 'strings.replace_n';
  operandOf(name, 1, patterns, 'object');
  operandOf(name, 2, s, 'string');
  // entries() is OPA's key order, which is the order OPA hands the pairs to Go's replacer and so
  // the priority order at each position. Bucketing by first code unit keeps that order within the
  // only patterns that can match at a position.
  const byFirst = new Map();
  let empty = null;
  for (const [key, value] of patterns.entries()) {
    if (!isString(key)) throw operandError(name, 1, 'non-string key found in pattern object');
    if (!isString(value)) throw operandError(name, 1, 'non-string value found in pattern object');
    if (key === '') empty = value;
    else if (byFirst.has(key[0])) byFirst.get(key[0]).push([key, value]);
    else byFirst.set(key[0], [[key, value]]);
  }
  let out = '';
  let i = 0;
  for (;;) {
    if (empty !== null) out += empty;
    if (i >= s.length) return out;
    const hit = (byFirst.get(s[i]) ?? []).find(([key]) => s.startsWith(key, i));
    if (hit !== undefined) {
      out += hit[1];
      i += hit[0].length;
    } else {
      const width = widthAt(s, i);
      out += s.slice(i, i + width);
      i += width;
    }
  }
}

// The integer a number operand is, as a bigint with its magnitude clamped past any string's
// length, or null when the number is fractional (OPA's NumberToInt failing: undefined, no error).
function integerOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return 0n;
  if (BigInt(d.digits.length) > d.exp) return null;
  if (d.exp > 18n) return BigInt(d.sign) * 10n ** 18n;
  return toBigInt(n);
}

function substring([s, start, length]) {
  operandOf('substring', 1, s, 'string');
  operandOf('substring', 2, start, 'number');
  operandOf('substring', 3, length, 'number');
  const from = integerOf(start);
  const count = integerOf(length);
  if (from === null || count === null) return undefined;
  if (from < 0n) throw builtinError('substring', 'negative offset');
  const runes = [...s];
  if (from >= BigInt(runes.length)) return '';
  const begin = Number(from);
  if (count < 0n) return runes.slice(begin).join('');
  return runes.slice(begin, begin + Number(count)).join('');
}

defineBuiltin('replace', { fn: replace });
defineBuiltin('strings.replace_n', { fn: replaceN });
defineBuiltin('substring', { fn: substring });
