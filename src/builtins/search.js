// L059-search: contains, indexof, indexof_n, strings.count (code point indices). Its row is in DESIGN.md "Leaves".
//
// Every index and length here is a count of UTF-8 code points, not of JavaScript's UTF-16 units: OPA resolves each
// byte offset of Go's strings package back to code points with utf8.RuneCountInString, so `indexof("🍧...", "🍮")` is
// 4, not 8. contains(name, haystack, needle) is Go's strings.Contains. indexof(name, haystack, needle) is
// strings.Index in code points, or -1 when absent; an empty needle is `eval_builtin_error "<name>: empty search
// character"`. indexof_n is every non-overlapping match as a code-point index, in order. strings.count is Go's
// strings.Count: a non-overlapping count, an empty needle is one more than the code-point length, and an empty
// haystack with a non-empty needle is 0.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { num } from '../core/number.js';
import { arrayOf } from '../core/value.js';

/** The code-point index of UTF-16 offset `index` in `text`, the way utf8.RuneCountInString counts it. */
function codePointIndex(text, index) {
  let count = 0;
  for (let i = 0; i < index; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0xdc00 || unit > 0xdfff) count++;
  }
  return count;
}

/** The code-point length of `text`. */
function codePointLength(text) {
  return codePointIndex(text, text.length);
}

/** Every non-overlapping UTF-16 start offset of `needle` in `text`. */
function matchOffsets(text, needle) {
  const offsets = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf(needle, from);
    if (at === -1) return offsets;
    offsets.push(at);
    from = at + needle.length;
  }
}

/** Both operands as strings, in OPA's operand order: 1 is the haystack, 2 the needle. */
function strings(name, values) {
  return [operandOf(name, 1, values[0], 'string'), operandOf(name, 2, values[1], 'string')];
}

function needleOf(name, needle) {
  if (needle === '') throw builtinError(name, 'empty search character');
}

function contains(values) {
  const [haystack, needle] = strings('contains', values);
  return haystack.includes(needle);
}

function indexOf(values) {
  const [haystack, needle] = strings('indexof', values);
  needleOf('indexof', needle);
  const at = haystack.indexOf(needle);
  return num(at === -1 ? -1 : codePointIndex(haystack, at));
}

function indexOfN(values) {
  const [haystack, needle] = strings('indexof_n', values);
  needleOf('indexof_n', needle);
  return arrayOf(matchOffsets(haystack, needle).map((at) => num(codePointIndex(haystack, at))));
}

function stringsCount(values) {
  const [haystack, needle] = strings('strings.count', values);
  if (needle === '') return num(codePointLength(haystack) + 1);
  return num(matchOffsets(haystack, needle).length);
}

defineBuiltin('contains', { fn: contains });
defineBuiltin('indexof', { fn: indexOf });
defineBuiltin('indexof_n', { fn: indexOfN });
defineBuiltin('strings.count', { fn: stringsCount });
