import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const isSpace = (rune) => /[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/u.test(rune);

function trimSet(text, cutset, left, right) {
  const chars = Array.from(text);
  const set = new Set(Array.from(cutset));
  let start = 0;
  let end = chars.length;
  while (left && start < end && set.has(chars[start])) start += 1;
  while (right && end > start && set.has(chars[end - 1])) end -= 1;
  return chars.slice(start, end).join('');
}

function trimSpace(text) {
  const chars = Array.from(text);
  let start = 0;
  let end = chars.length;
  while (start < end && isSpace(chars[start])) start += 1;
  while (end > start && isSpace(chars[end - 1])) end -= 1;
  return chars.slice(start, end).join('');
}

function stringArg(name, position, value) {
  return operandOf(name, position, value, 'string');
}

function trim(args) {
  const text = stringArg('trim', 1, args[0]);
  const cutset = stringArg('trim', 2, args[1]);
  return trimSet(text, cutset, true, true);
}

function trimLeft(args) {
  const text = stringArg('trim_left', 1, args[0]);
  const cutset = stringArg('trim_left', 2, args[1]);
  return trimSet(text, cutset, true, false);
}

function trimRight(args) {
  const text = stringArg('trim_right', 1, args[0]);
  const cutset = stringArg('trim_right', 2, args[1]);
  return trimSet(text, cutset, false, true);
}

function trimPrefix(args) {
  const text = stringArg('trim_prefix', 1, args[0]);
  const prefix = stringArg('trim_prefix', 2, args[1]);
  return text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

function trimSuffix(args) {
  const text = stringArg('trim_suffix', 1, args[0]);
  const suffix = stringArg('trim_suffix', 2, args[1]);
  return text.endsWith(suffix) ? text.slice(0, text.length - suffix.length) : text;
}

function trimSpaceBuiltin(args) {
  return trimSpace(stringArg('trim_space', 1, args[0]));
}

defineBuiltin('trim', { fn: trim });
defineBuiltin('trim_left', { fn: trimLeft });
defineBuiltin('trim_right', { fn: trimRight });
defineBuiltin('trim_prefix', { fn: trimPrefix });
defineBuiltin('trim_suffix', { fn: trimSuffix });
defineBuiltin('trim_space', { fn: trimSpaceBuiltin });
