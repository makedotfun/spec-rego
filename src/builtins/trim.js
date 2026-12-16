// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (Go's unicode.IsSpace). Its row is in
// DESIGN.md "Leaves".
//
// OPA's six string builtins (topdown/builtins.go at v1.23.0: builtinTrim, builtinTrimLeft, builtinTrimRight,
// builtinTrimPrefix, builtinTrimSuffix, builtinTrimSpace) are Go's strings.Trim, TrimLeft, TrimRight, TrimPrefix,
// TrimSuffix and TrimSpace, over runes: a cutset is a set of runes, a prefix or suffix is cut only when it is there
// whole, and TrimSpace cuts Go's unicode.IsSpace runes (not JavaScript's trim set: U+FEFF is not cut, U+00A0 is).
// A wrong operand type is eval_type_error `<name>: operand <pos> must be string but got <type>`
// (src/core/operands.js); these builtins have no other failure, so they never throw eval_builtin_error.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

/** Whether the code point is a Go unicode.IsSpace rune (Unicode's White_Space property). */
function isSpace(cp) {
  return (cp >= 0x09 && cp <= 0x0d) || cp === 0x20 || cp === 0x85 || cp === 0xa0 || cp === 0x1680
    || (cp >= 0x2000 && cp <= 0x200a) || cp === 0x2028 || cp === 0x2029 || cp === 0x202f || cp === 0x205f || cp === 0x3000;
}

/**
 * `s` with its leading runes cut while `cut` holds and its trailing runes cut while `cut` holds, on the sides
 * `left` and `right` ask for (Go's strings.Trim, TrimLeft, TrimRight and TrimSpace over runes).
 */
function trimSides(s, cut, left, right) {
  const runes = [...s];
  let start = 0;
  if (left) {
    while (start < runes.length && cut(runes[start])) start += 1;
  }
  let end = runes.length;
  if (right) {
    while (end > start && cut(runes[end - 1])) end -= 1;
  }
  return runes.slice(start, end).join('');
}

/**
 * `s` with `affix` cut from the front when `front`, from the back otherwise, only when it is there whole
 * (Go's strings.TrimPrefix and TrimSuffix over runes).
 */
function trimAffix(s, affix, front) {
  const runes = [...s];
  const parts = [...affix];
  if (parts.length > runes.length) return s;
  const at = front ? 0 : runes.length - parts.length;
  for (let i = 0; i < parts.length; i += 1) {
    if (runes[at + i] !== parts[i]) return s;
  }
  return front ? runes.slice(parts.length).join('') : runes.slice(0, runes.length - parts.length).join('');
}

/** The two string operands of the builtin `name`, in OPA's order (operand 1 first, then operand 2). */
function stringPair(name, args) {
  return [operandOf(name, 1, args[0], 'string'), operandOf(name, 2, args[1], 'string')];
}

/** `trim`, `trim_left` or `trim_right` of `args` (the cutset is a set of runes). */
function trimCut(name, args, left, right) {
  const [s, cutset] = stringPair(name, args);
  const cut = new Set([...cutset]);
  return trimSides(s, (rune) => cut.has(rune), left, right);
}

/** `trim_prefix` or `trim_suffix` of `args`. */
function trimEnds(name, args, front) {
  const [s, affix] = stringPair(name, args);
  return trimAffix(s, affix, front);
}

/** `trim_space` of `args` (Go's unicode.IsSpace runes). */
function trimSpace(args) {
  return trimSides(operandOf('trim_space', 1, args[0], 'string'), (rune) => isSpace(rune.codePointAt(0)), true, true);
}

defineBuiltin('trim', { fn: (args) => trimCut('trim', args, true, true) });
defineBuiltin('trim_left', { fn: (args) => trimCut('trim_left', args, true, false) });
defineBuiltin('trim_right', { fn: (args) => trimCut('trim_right', args, false, true) });
defineBuiltin('trim_prefix', { fn: (args) => trimEnds('trim_prefix', args, true) });
defineBuiltin('trim_suffix', { fn: (args) => trimEnds('trim_suffix', args, false) });
defineBuiltin('trim_space', { fn: trimSpace });
