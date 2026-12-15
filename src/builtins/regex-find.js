// L074-regex-find: regex.find_n, regex.find_all_string_submatch_n. Its row is in DESIGN.md "Leaves".
//
// Both are OPA v1.23's builtins over Go's regexp (RE2 syntax, leftmost-first): find_n(pattern, string, n)
// is the successive non-overlapping matches of pattern in string, find_all_string_submatch_n the same with
// each match's capture groups after it (an unmatched group is ""). n bounds how many: 0 is [], a negative
// n is all of them, and no match at all is [] (never null). The walk is Go's allMatches: an empty match
// is taken, the search then advances one code point from where it started, and an empty match at the end
// of the previous match is passed over, so `^.*$` on "abc" is ["abc"], not ["abc", ""], and `b*` on "ab"
// is ["", "b"]. A wrong operand type (n must be an integer number) is an eval_type_error; a malformed
// pattern is an eval_builtin_error in Go's words, `error parsing regexp: <reason>: \`<fragment>\``.
//
// L073-re2 is not landed, so this leaf is self-contained: the RE2 pattern is translated to a JavaScript
// RegExp (unicode mode, for code points) and matched with it, whose leftmost-first order is RE2's.
// The translation rewrites what differs: (?P<name>..) and (?<name>..) captures (renamed, so duplicate
// names are fine), \A and \z and ^ and $ as lookarounds for the text/line ends the m flag selects, `.`
// as [^\n] unless s, \s and \S as Go's ASCII set (no \v), POSIX classes [:alpha:] and [:^alpha:] inside
// [...] expanded to ranges, \p{Greek} to a JavaScript script property, \x{..} and octal escapes and \a
// to \u{..}, \Q..\E to literals, and the i flag scoped with (?i:..) / (?-i:..) modifier groups while
// m, s and U (swap greedy: a lazy quantifier becomes greedy and the other way round) are applied as the
// pattern is read. Lookarounds, backreferences and \u are not RE2 and are refused in Go's words.

import { isInteger, toBigInt } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber, typeName } from '../core/value.js';
import { compilePattern } from './regex-find/translate.js';

// Operand 3, the count: an integer number, as a limit (0, a positive count, or Infinity for all).
// A count past the integer range, of either sign, is all of them.
function countOperand(name, value) {
  if (!isNumber(value)) throw operandError(name, 3, `must be integer number but got ${typeName(value)}`);
  if (!isInteger(value)) throw operandError(name, 3, 'must be integer number but got floating-point number');
  const count = toBigInt(value);
  if (count === null || count < 0n) return Infinity;
  return count === 0n ? 0 : Number(count);
}

function find(name, [pattern, text, count], submatch) {
  operandOf(name, 1, pattern, 'string');
  operandOf(name, 2, text, 'string');
  const limit = countOperand(name, count);
  const regex = compilePattern(name, pattern);
  const out = [];
  let pos = 0;
  let prevMatchEnd = -1;
  while (limit > 0 && out.length < limit && pos <= text.length) {
    regex.lastIndex = pos;
    const match = regex.exec(text);
    if (match === null) break;
    const end = match.index + match[0].length;
    const empty = match[0].length === 0;
    const accept = !empty || end !== prevMatchEnd;
    if (empty) {
      pos = pos < text.length ? pos + (text.codePointAt(pos) > 0xffff ? 2 : 1) : text.length + 1;
    } else {
      pos = end;
    }
    prevMatchEnd = end;
    if (accept) out.push(submatch ? arrayOf([...match].map((group) => group ?? '')) : match[0]);
  }
  return arrayOf(out);
}

defineBuiltin('regex.find_n', { fn: (args) => find('regex.find_n', args, false) });
defineBuiltin('regex.find_all_string_submatch_n', {
  fn: (args) => find('regex.find_all_string_submatch_n', args, true),
});
