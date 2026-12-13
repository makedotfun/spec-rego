// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (Go's unicode.IsSpace). Its row
// is in DESIGN.md "Leaves".
//
// OPA's trim family (topdown/builtins.go) is Go's strings package: Trim, TrimLeft and TrimRight cut every
// leading and/or trailing rune that appears in the cutset, TrimPrefix and TrimSuffix cut one literal affix,
// and TrimSpace cuts Go's unicode.IsSpace runes. The cutset is a set of runes, so it is read by code point,
// and the string is cut by code point too: a surrogate pair is one rune, never half of one. IsSpace is Go's
// White_Space table, spelled out below; it is not JavaScript's \s, which adds U+FEFF and misses U+0085.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const SPACE = new Set([
  '\t', '\n', '\v', '\f', '\r', ' ', '\u0085', '\u00a0', '\u1680',
  '\u2000', '\u2001', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006',
  '\u2007', '\u2008', '\u2009', '\u200a', '\u2028', '\u2029', '\u202f',
  '\u205f', '\u3000',
]);

const runes = (s) => [...s];

function cut(s, keep, left, right) {
  const chars = runes(s);
  let start = 0;
  let end = chars.length;
  if (left) while (start < end && !keep(chars[start])) start += 1;
  if (right) while (end > start && !keep(chars[end - 1])) end -= 1;
  return chars.slice(start, end).join('');
}

function trimWith(name, args, left, right) {
  const s = operandOf(name, 1, args[0], 'string');
  const cutset = new Set(runes(operandOf(name, 2, args[1], 'string')));
  return cut(s, (ch) => !cutset.has(ch), left, right);
}

function affix(name, args, prefix) {
  const s = operandOf(name, 1, args[0], 'string');
  const part = operandOf(name, 2, args[1], 'string');
  if (prefix) return s.startsWith(part) ? s.slice(part.length) : s;
  return s.endsWith(part) ? s.slice(0, s.length - part.length) : s;
}

defineBuiltin('trim', { fn: (args) => trimWith('trim', args, true, true) });
defineBuiltin('trim_left', { fn: (args) => trimWith('trim_left', args, true, false) });
defineBuiltin('trim_right', { fn: (args) => trimWith('trim_right', args, false, true) });
defineBuiltin('trim_prefix', { fn: (args) => affix('trim_prefix', args, true) });
defineBuiltin('trim_suffix', { fn: (args) => affix('trim_suffix', args, false) });
defineBuiltin('trim_space', {
  fn: (args) => cut(operandOf('trim_space', 1, args[0], 'string'), (ch) => !SPACE.has(ch), true, true),
});
