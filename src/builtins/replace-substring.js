// L060-replace-substring: replace, strings.replace_n, substring. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's three string builtins (v1/topdown/strings.go), each a thin reading of Go's strings package:
//
// - replace(s, old, new) is strings.ReplaceAll: non-overlapping matches, left to right, the replacement never
//   re-scanned. An empty old matches before every rune and at the end, so new is inserted at every code-point
//   boundary (once, for the empty string).
// - strings.replace_n(pattern, s) builds a strings.NewReplacer from the pattern object's entries. An object
//   iterates in compare() order (DESIGN.md "Values"), so the pairs reach the replacer in sorted key order, and
//   that order is the priority: the scan runs left to right over s, at each position the first pattern in key
//   order that matches there wins (not the longest: {"a": "y", "aa": "x"} turns "aa" into "yy"), its
//   replacement is emitted without being re-scanned, and the scan resumes after the matched text. Where no
//   pattern matches, one code point is copied. The empty pattern is the smallest key and matches at every
//   boundary: its replacement is emitted before each code point or match and at the end, while a non-empty
//   pattern matching at that same position still replaces its text ({"": "X", "a": "Y"} turns "ab" into
//   "XYXbX"). A non-string key or value in the pattern object is refused in OPA's words, in entry order.
// - substring(s, start, length) counts code points, never UTF-16 units: the portion of s from start, of the
//   given length, clamped to the end of s; any negative length is the remainder, a start past the end is "",
//   and a negative start is the eval_builtin_error `substring: negative offset`. Its indices are OPA's
//   IntOperand (topdown/builtins): a number whose text is not a plain integer in int64 range is read as a
//   float64 and must land on an integer, so 2.0 and 1e1 are indices and 1.5 is `operand <pos> must be integer
//   number but got floating-point number`; the float64 reading also decides the extremes (an index whose
//   float64 is out of int64 range converts as Go converts it, to the smallest int64, so a huge start is a
//   negative offset and a huge length is a negative length, the remainder).
//
// Every operand is checked in position order with src/core/operands.js and a failure always throws; whether
// the error stops the query (strict) or only leaves the call undefined is the evaluator's business.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isString } from '../core/value.js';

// replace(s, old, new): strings.ReplaceAll, with the empty old inserting at every code-point boundary.
function replace([s, old, replacement]) {
  operandOf('replace', 1, s, 'string');
  operandOf('replace', 2, old, 'string');
  operandOf('replace', 3, replacement, 'string');
  if (old === '') {
    if (s === '') return replacement;
    return replacement + [...s].join(replacement) + replacement;
  }
  return s.split(old).join(replacement);
}

// The pattern object's entries as [old, new] pairs in key order, refusing a non-string key or value.
function patternsOf(pattern) {
  const pairs = [];
  for (const [key, value] of pattern.entries()) {
    if (!isString(key)) throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
    if (!isString(value)) throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
    pairs.push([key, value]);
  }
  return pairs;
}

// strings.replace_n(pattern, s): a strings.NewReplacer over the pairs in key order (see the header).
function replaceN([pattern, s]) {
  operandOf('strings.replace_n', 1, pattern, 'object');
  operandOf('strings.replace_n', 2, s, 'string');
  const pairs = patternsOf(pattern);
  const empty = pairs.find(([old]) => old === '');
  // Non-empty patterns grouped by first code point, each group still in key order: only a pattern whose
  // first code point is the one at the scan position can match there.
  const byFirst = new Map();
  for (const [old, replacement] of pairs) {
    if (old === '') continue;
    const first = String.fromCodePoint(old.codePointAt(0));
    if (!byFirst.has(first)) byFirst.set(first, []);
    byFirst.get(first).push([old, replacement]);
  }
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (empty !== undefined) out += empty[1];
    const ch = String.fromCodePoint(s.codePointAt(i));
    const match = (byFirst.get(ch) ?? []).find(([old]) => s.startsWith(old, i));
    if (match !== undefined) {
      out += match[1];
      i += match[0].length;
    } else {
      out += ch;
      i += ch.length;
    }
  }
  if (empty !== undefined) out += empty[1];
  return out;
}

const MIN_INT64 = -(2n ** 63n);
const MAX_INT64 = 2n ** 63n - 1n;

// OPA's IntOperand reading of a number (see the header): its int64 value as a bigint, or null when the
// number is not an integer under that reading.
function intValue(n) {
  if (/^-?[0-9]+$/.test(n.text)) {
    const v = BigInt(n.text);
    if (v >= MIN_INT64 && v <= MAX_INT64) return v;
  }
  const f = Number(n.text);
  if (!Number.isFinite(f) || Math.trunc(f) !== f) return null;
  if (f === 0 && /[1-9]/.test(n.text)) return null; // a nonzero number underflowing float64: a range error
  if (f >= 2 ** 63 || f < -(2 ** 63)) return MIN_INT64; // Go's float64-to-int64 conversion out of range
  return BigInt(f);
}

// The integer index at position pos, in OPA's words when the operand is not one.
function indexOperand(pos, value) {
  if (!isNumber(value)) operandOf('substring', pos, value, 'number');
  const v = intValue(value);
  if (v === null) {
    throw operandError('substring', pos, 'must be integer number but got floating-point number');
  }
  return v;
}

// substring(s, start, length): code-point indices, a negative length the remainder, a negative start refused.
function substring([s, start, length]) {
  operandOf('substring', 1, s, 'string');
  const from = indexOperand(2, start);
  const count = indexOperand(3, length);
  if (from < 0n) throw builtinError('substring', 'negative offset');
  const runes = [...s];
  if (from >= BigInt(runes.length)) return '';
  const begin = Number(from);
  const end = count < 0n ? runes.length : Math.min(runes.length, begin + Number(count));
  return runes.slice(begin, end).join('');
}

defineBuiltin('replace', { fn: replace });
defineBuiltin('strings.replace_n', { fn: replaceN });
defineBuiltin('substring', { fn: substring });
