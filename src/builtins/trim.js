// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (Go's unicode.IsSpace). Its row is
// in DESIGN.md "Leaves".
//
// OPA's v1/topdown/strings.go (builtinTrim, builtinTrimLeft, builtinTrimRight, builtinTrimPrefix,
// builtinTrimSuffix, builtinTrimSpace) over Go's strings.Trim family; Open Policy Agent is copyright The OPA
// Authors, Apache License 2.0 (NOTICE.md). trim/trim_left/trim_right treat operand 2 as a set of Unicode code
// points; trim_space strips Go's White_Space characters.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const WHITE_SPACE = /^[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$/u;

function stringOperand(name, pos, value) {
  if (!isString(value)) throw operandTypeError(name, pos, value, 'string');
  return value;
}

function cutsetOf(name, value) {
  return new Set(Array.from(stringOperand(name, 2, value)));
}

function trimLeft(text, cutset) {
  const chars = Array.from(text);
  let at = 0;
  while (at < chars.length && cutset.has(chars[at])) at += 1;
  return chars.slice(at).join('');
}

function trimRight(text, cutset) {
  const chars = Array.from(text);
  let end = chars.length;
  while (end > 0 && cutset.has(chars[end - 1])) end -= 1;
  return chars.slice(0, end).join('');
}

function trimBoth([text, cut]) {
  stringOperand('trim', 1, text);
  const cutset = cutsetOf('trim', cut);
  return trimRight(trimLeft(text, cutset), cutset);
}

function trimLeftCall([text, cut]) {
  stringOperand('trim_left', 1, text);
  return trimLeft(text, cutsetOf('trim_left', cut));
}

function trimRightCall([text, cut]) {
  stringOperand('trim_right', 1, text);
  return trimRight(text, cutsetOf('trim_right', cut));
}

function trimPrefix([text, prefix]) {
  stringOperand('trim_prefix', 1, text);
  stringOperand('trim_prefix', 2, prefix);
  return text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

function trimSuffix([text, suffix]) {
  stringOperand('trim_suffix', 1, text);
  stringOperand('trim_suffix', 2, suffix);
  return text.endsWith(suffix) ? text.slice(0, text.length - suffix.length) : text;
}

function trimSpace([text]) {
  stringOperand('trim_space', 1, text);
  const chars = Array.from(text);
  let start = 0;
  while (start < chars.length && WHITE_SPACE.test(chars[start])) start += 1;
  let end = chars.length;
  while (end > start && WHITE_SPACE.test(chars[end - 1])) end -= 1;
  return chars.slice(start, end).join('');
}

defineBuiltin('trim', { fn: trimBoth });
defineBuiltin('trim_left', { fn: trimLeftCall });
defineBuiltin('trim_right', { fn: trimRightCall });
defineBuiltin('trim_prefix', { fn: trimPrefix });
defineBuiltin('trim_suffix', { fn: trimSuffix });
defineBuiltin('trim_space', { fn: trimSpace });
