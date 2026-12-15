// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (Go's unicode.IsSpace). Its row is
// in DESIGN.md "Leaves".
//
// OPA's trim family is Go's strings.Trim, TrimLeft and TrimRight: the cutset is a set of runes, not a prefix or
// suffix string, and every leading and/or trailing rune of the string that is in the set is removed, in any order
// and however many times, stopping at the first rune outside the set. An empty cutset, or an empty string, trims
// nothing. trim_prefix and trim_suffix are Go's strings.TrimPrefix and TrimSuffix instead: the whole second
// operand is removed once, and only when the string begins or ends with it exactly; otherwise the string stands.
//
// trim_space is Go's strings.TrimSpace: it removes leading and trailing runes for which unicode.IsSpace holds.
// That is '\t', '\n', '\v', '\f', '\r', ' ', U+0085 and U+00A0 in Latin-1, and the Unicode White_Space property
// beyond it: U+1680, U+2000-U+200A, U+2028, U+2029, U+202F, U+205F and U+3000. It is not JavaScript's \s or
// String.prototype.trim, which miss U+0085 and also strip U+FEFF; U+200B (zero width space) is not space either.
//
// Runes are code points, so an astral character in the string or the cutset is one rune. A lone surrogate is the
// JavaScript string's invalid UTF-8: Go decodes each invalid byte as U+FFFD (utf8.RuneError), so here a lone
// surrogate counts as U+FFFD when matching the cutset, and a lone surrogate in the cutset puts U+FFFD in the set.
// The untrimmed middle is sliced out unchanged, as Go's Trim returns a slice of its input.
//
// Wrong operand types are the core operand type error under the builtin's own name; whether an error stops the
// query or only leaves the call undefined is the evaluator's business.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const REPLACEMENT = 0xfffd;

/** The rune at code-unit offset `i` of `s` as [code point, width in code units]; a lone surrogate is U+FFFD. */
function runeAt(s, i) {
  const cp = s.codePointAt(i);
  if (cp >= 0xd800 && cp <= 0xdfff) return [REPLACEMENT, 1];
  return [cp, cp > 0xffff ? 2 : 1];
}

/** The rune ending at code-unit offset `end` of `s` as [code point, width]; a lone surrogate is U+FFFD. */
function runeBefore(s, end) {
  const unit = s.charCodeAt(end - 1);
  if (unit >= 0xdc00 && unit <= 0xdfff && end >= 2) {
    const prev = s.charCodeAt(end - 2);
    if (prev >= 0xd800 && prev <= 0xdbff) return [s.codePointAt(end - 2), 2];
  }
  if (unit >= 0xd800 && unit <= 0xdfff) return [REPLACEMENT, 1];
  return [unit, 1];
}

/** `s` with leading runes (`left`) and trailing runes (`right`) satisfying `pred` removed. */
function trimBy(s, pred, left, right) {
  let start = 0;
  let end = s.length;
  while (left && start < end) {
    const [cp, width] = runeAt(s, start);
    if (!pred(cp)) break;
    start += width;
  }
  while (right && end > start) {
    const [cp, width] = runeBefore(s, end);
    if (!pred(cp)) break;
    end -= width;
  }
  return s.slice(start, end);
}

/** Go's strings.Trim / TrimLeft / TrimRight of `s` by the rune set `cutset`, as `left` and `right` say. */
function trimCutset(s, cutset, left, right) {
  if (s === '' || cutset === '') return s;
  const set = new Set();
  for (let i = 0; i < cutset.length;) {
    const [cp, width] = runeAt(cutset, i);
    set.add(cp);
    i += width;
  }
  return trimBy(s, (cp) => set.has(cp), left, right);
}

/** Go's unicode.IsSpace, outside the U+2000-U+200A range: Latin-1's spaces and the rest of White_Space. */
const SPACE = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, // \t \n \v \f \r, space, U+0085, U+00A0
  0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);
const isSpace = (cp) => SPACE.has(cp) || (cp >= 0x2000 && cp <= 0x200a);

/** A two-string builtin of this leaf: both operands checked in order, then `apply(s, second)`. */
function twoStrings(name, apply) {
  return ([a, b]) => apply(operandOf(name, 1, a, 'string'), operandOf(name, 2, b, 'string'));
}

defineBuiltin('trim', { fn: twoStrings('trim', (s, cutset) => trimCutset(s, cutset, true, true)) });
defineBuiltin('trim_left', { fn: twoStrings('trim_left', (s, cutset) => trimCutset(s, cutset, true, false)) });
defineBuiltin('trim_right', { fn: twoStrings('trim_right', (s, cutset) => trimCutset(s, cutset, false, true)) });
defineBuiltin('trim_prefix', {
  fn: twoStrings('trim_prefix', (s, prefix) => (s.startsWith(prefix) ? s.slice(prefix.length) : s)),
});
defineBuiltin('trim_suffix', {
  fn: twoStrings('trim_suffix', (s, suffix) => (s.endsWith(suffix) ? s.slice(0, s.length - suffix.length) : s)),
});
defineBuiltin('trim_space', {
  fn: ([a]) => trimBy(operandOf('trim_space', 1, a, 'string'), isSpace, true, true),
});
