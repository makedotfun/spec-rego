// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (Go's unicode.IsSpace). Its row is
// in DESIGN.md "Leaves".
//
// OPA's trim builtins are Go's strings package (topdown/strings.go). trim, trim_left and trim_right take a cutset:
// the set of code points in the second operand, each stripped again and again from both ends, the left end or the
// right end, so trim("...foo.bar...", ".fr") is "oo.ba" and an empty cutset strips nothing. The cutset is read by
// code point, never UTF-16 unit, so a character past the BMP is one member of the set. trim_prefix and
// trim_suffix take a whole string instead and strip it once, only when the operand begins or ends with it, so
// trim_prefix("aaa", "aa") is "a" and a prefix that is not there leaves the string as it is.
//
// trim_space strips Go's unicode.IsSpace set from both ends: the ASCII space characters (tab, line feed,
// vertical tab, form feed, carriage return and space), U+0085 and U+00A0, and the Unicode space separators
// U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F and U+3000. That is not JavaScript's whitespace: it
// holds U+0085, which JavaScript leaves, and leaves U+FEFF and U+200B, which JavaScript's trim strips or a reader
// might expect stripped. A non-string operand is refused with eval_type_error naming its position, operands in
// order; whether that stops the query or only leaves the call undefined is the evaluator's business (DESIGN.md
// "Builtin errors").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// Go's unicode.IsSpace, as the set of code points it holds.
const SPACE = new Set(['\t', '\n', '\v', '\f', '\r', ' ', '\u0085', '\u00a0', '\u1680', '\u2028', '\u2029',
  '\u202f', '\u205f', '\u3000']);
for (let cp = 0x2000; cp <= 0x200a; cp += 1) SPACE.add(String.fromCodePoint(cp));

// `s` with every code point of `cut` stripped from the left end, the right end, or both, as the flags say.
function trimCut(s, cut, left, right) {
  if (cut.size === 0) return s;
  const chars = [...s];
  let lo = 0;
  let hi = chars.length;
  if (left) while (lo < hi && cut.has(chars[lo])) lo += 1;
  if (right) while (hi > lo && cut.has(chars[hi - 1])) hi -= 1;
  return chars.slice(lo, hi).join('');
}

function cutset(name, left, right, [s, cut]) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, cut, 'string');
  return trimCut(s, new Set(cut), left, right);
}

function affix(name, prefix, [s, fix]) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, fix, 'string');
  if (prefix) return s.startsWith(fix) ? s.slice(fix.length) : s;
  return s.endsWith(fix) ? s.slice(0, s.length - fix.length) : s;
}

function trimSpace([s]) {
  operandOf('trim_space', 1, s, 'string');
  return trimCut(s, SPACE, true, true);
}

defineBuiltin('trim', { fn: (args) => cutset('trim', true, true, args) });
defineBuiltin('trim_left', { fn: (args) => cutset('trim_left', true, false, args) });
defineBuiltin('trim_right', { fn: (args) => cutset('trim_right', false, true, args) });
defineBuiltin('trim_prefix', { fn: (args) => affix('trim_prefix', true, args) });
defineBuiltin('trim_suffix', { fn: (args) => affix('trim_suffix', false, args) });
defineBuiltin('trim_space', { fn: trimSpace });
