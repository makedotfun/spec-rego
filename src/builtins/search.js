// L059-search: contains, indexof, indexof_n, strings.count (code point indices). Its row is in DESIGN.md "Leaves".
//
// OPA's topdown string builtins search the haystack for the needle as Go's strings package does, but the indices
// indexof and indexof_n report count code points, not bytes or UTF-16 units: a match behind an astral character
// is at the count of the code points before it. indexof and indexof_n refuse an empty needle ("empty search
// character"); contains of an empty needle holds, and strings.count of one is the code point count plus one.
// indexof_n reports overlapping matches too, resuming one code point behind each match, so
// indexof_n("aaa", "aa") is [0, 1]; strings.count counts non-overlapping matches, so
// strings.count("11111", "11") is 2.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

/** The two string operands of `name`, checked in OPA's order. */
function operands(name, [haystack, needle]) {
  return [operandOf(name, 1, haystack, 'string'), operandOf(name, 2, needle, 'string')];
}

/** The code point index of `needle` in `points` at or after `from`, or -1; `needle` is a code point array. */
function find(points, needle, from) {
  for (let i = from; i + needle.length <= points.length; i += 1) {
    if (needle.every((point, j) => points[i + j] === point)) return i;
  }
  return -1;
}

/** Every code point index of `needle` in `haystack`, in order, resuming `step(needle)` on; `needle` is not empty. */
function indices(haystack, needle, step) {
  const points = [...haystack];
  const wanted = [...needle];
  const found = [];
  for (let at = find(points, wanted, 0); at !== -1; at = find(points, wanted, at + step(wanted))) {
    found.push(at);
  }
  return found;
}

/** The needle of indexof/indexof_n, which OPA refuses when empty. */
function searched(name, needle) {
  if (needle === '') throw builtinError(name, 'empty search character');
  return needle;
}

function contains(args) {
  const [haystack, needle] = operands('contains', args);
  return find([...haystack], [...needle], 0) !== -1;
}

function indexof(args) {
  const [haystack, needle] = operands('indexof', args);
  return num(find([...haystack], [...searched('indexof', needle)], 0));
}

function indexofN(args) {
  const [haystack, needle] = operands('indexof_n', args);
  return arrayOf(indices(haystack, searched('indexof_n', needle), () => 1).map((at) => num(at)));
}

function count(args) {
  const [haystack, needle] = operands('strings.count', args);
  if (needle === '') return num([...haystack].length + 1);
  return num(indices(haystack, needle, (wanted) => wanted.length).length);
}

defineBuiltin('contains', { fn: contains });
defineBuiltin('indexof', { fn: indexof });
defineBuiltin('indexof_n', { fn: indexofN });
defineBuiltin('strings.count', { fn: count });
