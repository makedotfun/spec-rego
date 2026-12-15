// L059-search: contains, indexof, indexof_n, strings.count (code point indices). Its row is in DESIGN.md
// "Leaves".
//
// OPA's contains is Go's strings.Contains: a plain substring test, so the empty search string is contained
// in every string, the empty string included. indexof and indexof_n report positions as code point indices
// (runes, not bytes and not UTF-16 code units): indexof is the first occurrence's index, or -1 when there
// is none; indexof_n is every occurrence's index, left to right and non-overlapping — after a match the
// search resumes past it, so indexof_n("11111", "11") is [0, 2], as strings.count's counting is too. An
// empty search string is refused by both indexof and indexof_n with the builtin error "empty search
// character", even in the empty string.
//
// strings.count is Go's strings.Count: non-overlapping occurrences, with the empty search string counting
// one more than the number of code points (strings.count("dummy", "") is 6, strings.count("", "") is 1).
// Wrong operand types are the core operand type error under the builtin's own name; whether an error stops
// the query or only leaves the call undefined is the evaluator's business.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

/** The code point index of code-unit offset `at` in `s` (a surrogate pair counts once, a lone surrogate once). */
const codePointsBefore = (s, at) => [...s.slice(0, at)].length;

/** The two string operands of `name`, checked in order. */
function operands(name, [a, b]) {
  return [operandOf(name, 1, a, 'string'), operandOf(name, 2, b, 'string')];
}

function indexOf(args) {
  const [s, search] = operands('indexof', args);
  if (search === '') throw builtinError('indexof', 'empty search character');
  const at = s.indexOf(search);
  return num(at === -1 ? -1 : codePointsBefore(s, at));
}

function indexOfN(args) {
  const [s, search] = operands('indexof_n', args);
  if (search === '') throw builtinError('indexof_n', 'empty search character');
  const indices = [];
  let from = 0;
  for (;;) {
    const at = s.indexOf(search, from);
    if (at === -1) return arrayOf(indices);
    indices.push(num(codePointsBefore(s, at)));
    from = at + search.length;
  }
}

function count(args) {
  const [s, search] = operands('strings.count', args);
  if (search === '') return num([...s].length + 1);
  let found = 0;
  let from = 0;
  for (;;) {
    const at = s.indexOf(search, from);
    if (at === -1) return num(found);
    found++;
    from = at + search.length;
  }
}

defineBuiltin('contains', {
  fn: (args) => {
    const [s, search] = operands('contains', args);
    return s.includes(search);
  },
});
defineBuiltin('indexof', { fn: indexOf });
defineBuiltin('indexof_n', { fn: indexOfN });
defineBuiltin('strings.count', { fn: count });
