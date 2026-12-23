// L074-regex-find: regex.find_n, regex.find_all_string_submatch_n. Its row is in DESIGN.md
// "Leaves".
//
// OPA v1.23.0 (v1/topdown/regex.go) over Go's regexp: both builtins check the pattern and the
// value are strings and the count is an integer number, in that order, and only then compile the
// pattern, so a bad pattern is reported after every operand error, as an eval_builtin_error
// carrying Go's message (`regex.find_n: error parsing regexp: ...`). The count is OPA's
// IntOperand, which reads the number's text as a signed 64-bit integer: a decimal point is
// allowed only when zeros follow it and at most nineteen characters follow the sign, so 2.0
// counts while 2e0, 1.5 and 9223372036854775808 fail as floating-point numbers.
//
// The matches are Go's FindAllString / FindAllStringSubmatch: successive non-overlapping
// leftmost-first matches (L073's compileRegex), at most n of them, all of them for any negative
// n, and none for n = 0; no match at all is the empty array, never undefined. An empty match
// abutting the end of the previous match is ignored, and the scan then steps one code point
// past it, as Go's allMatches does: `a*` over "baa" finds "" and "aa", not a final "" too,
// while the empty pattern over "ab" finds three empty matches. find_all_string_submatch_n
// answers each match as the whole match followed by every capture group in order, a group that
// did not take part as the empty string, as Go writes it.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { compileRegex } from './re2.js';

const MIN_INT64 = -(2n ** 63n);
const MAX_INT64 = 2n ** 63n - 1n;
const INTEGER_TEXT = /^(-?)([0-9]+)(?:\.0+)?$/;

/** Operand 3 as a bigint, or OPA's type error when its text is no 64-bit integer (see above). */
function countOf(name, value) {
  operandOf(name, 3, value, 'number');
  const m = INTEGER_TEXT.exec(value.text);
  const text = value.text.startsWith('-') ? value.text.slice(1) : value.text;
  if (m === null || text.length > 19) {
    throw operandError(name, 3, 'must be integer number but got floating-point number');
  }
  const n = BigInt(m[1] + m[2]);
  if (n < MIN_INT64 || n > MAX_INT64) {
    throw operandError(name, 3, 'must be integer number but got floating-point number');
  }
  return n;
}

/** The operands checked and the pattern compiled, as OPA orders them. */
function prepared(name, [pattern, value, count]) {
  operandOf(name, 1, pattern, 'string');
  operandOf(name, 2, value, 'string');
  const n = countOf(name, count);
  let compiled;
  try {
    compiled = compileRegex(pattern);
  } catch (err) {
    throw builtinError(name, err.message);
  }
  return { compiled, value, n };
}

/** Go's allMatches over L073's exec: the successive matches, empty ones handled as Go does. */
function matchesOf({ compiled, value, n }) {
  if (n === 0n) return [];
  const limit = n < 0n ? Infinity : Number(n);
  const out = [];
  let pos = 0;
  let prevEnd = -1;
  while (pos <= value.length && out.length < limit) {
    const match = compiled.exec(value, pos);
    if (match === null) break;
    const empty = match.index === match.end;
    if (!empty || match.end !== prevEnd) out.push(match);
    prevEnd = match.end;
    if (!empty) pos = match.end;
    else if (match.end >= value.length) pos = value.length + 1;
    else pos = match.end + (value.codePointAt(match.end) > 0xffff ? 2 : 1);
  }
  return out;
}

defineBuiltin('regex.find_n', {
  fn: (args) => arrayOf(matchesOf(prepared('regex.find_n', args)).map((match) => match.text)),
});

defineBuiltin('regex.find_all_string_submatch_n', {
  fn: (args) => {
    const ready = prepared('regex.find_all_string_submatch_n', args);
    return arrayOf(matchesOf(ready).map((match) => arrayOf(
      Array.from({ length: ready.compiled.numGroups + 1 }, (_, i) => {
        const group = match.groups[i];
        return group === null || group === undefined ? '' : group.text;
      }),
    )));
  },
});
