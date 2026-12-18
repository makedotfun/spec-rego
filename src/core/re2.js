// The RE2 engine behind every regex builtin: Go's regexp syntax and leftmost-first matching (re2/). It lives in core
// so that a leaf built on it needs no more of L073 than the exported compileRegex. Callers pass their builtin name to
// preserve strict diagnostics.
// Adapted from Go (BSD-3-Clause, Copyright The Go Authors).

import { parse } from './re2/parser.js';
import { compile } from './re2/program.js';
import { executable } from './re2/vm.js';

const cache = new Map();

/**
 * exec(text, from = 0) returns flat [start, end, group1Start, group1End, ...] code-point offsets,
 * -1 for absent captures, null on failure. all(text, limit, submatches) yields non-overlapping hits.
 * Both accept a string or an array of runes. match(text) skips capture tracking entirely.
 */
export function compileRegex(pattern, name = undefined, { validateOnly = false } = {}) {
  if (cache.has(pattern)) return cache.get(pattern);
  const { root, names } = parse(pattern, name);
  if (validateOnly) return;
  const program = compile(root);
  const result = executable(program, names);
  // Keep one-off, heavily expanded programs from occupying the cache across queries.
  if (program.code.length > 10000 || pattern.length > 10000) return result;
  if (cache.size >= 100) cache.delete(cache.keys().next().value);
  cache.set(pattern, result);
  return result;
}
