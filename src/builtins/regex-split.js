// L075-regex-split: regex.split. Its row is in DESIGN.md "Leaves".
//
// regex.split(pattern, string) is OPA v1.23's builtin over Go's regexp: Go's
// (*Regexp).Split(string, -1), the substrings of string between the successive non-overlapping
// matches of pattern (RE2 syntax, leftmost-first). The walk is Go's allMatches: an empty match is
// taken, the search then advances one code point, and an empty match at the end of the previous
// match is passed over. Split's own edges are Go's too: a non-empty pattern on "" is [""], while
// the empty pattern on "" is []; the empty pattern on "abc" is ["a", "b", "c"] (the empty matches
// at both ends yield no leading or trailing piece); a match ending at the end of the text leaves a
// trailing "" unless it is itself the empty match there, so regex.split("[a-z]+$", "foobar baz")
// is ["foobar ", ""] but regex.split("b*", "ab") is ["a", ""] and regex.split("x*", "ab") is
// ["a", "b"]. No match at all is [string]. A wrong operand type is an eval_type_error; a malformed
// pattern is an eval_builtin_error in Go's words, `error parsing regexp: <reason>: `<fragment>``.
//
// L073-re2 is not landed, so this leaf is self-contained: the RE2 pattern is translated to a
// JavaScript RegExp (unicode mode, for code points) and matched with it, whose leftmost-first
// order is RE2's. The translation rewrites what differs: (?P<name>..) and (?<name>..) captures
// (renamed, so duplicate names are fine), \A and \z and ^ and $ as lookarounds for the text/line
// ends the m flag selects, `.` as [^\n] unless s, \s and \S as Go's ASCII set (no \v), POSIX
// classes [:alpha:] and [:^alpha:] inside [...] expanded to ranges, \p{Greek} to a JavaScript
// script property, \x{..} and octal escapes and \a to \u{..}, \Q..\E to literals, and the i flag
// scoped with (?i:..) / (?-i:..) modifier groups while m, s and U (swap greedy: a lazy quantifier
// becomes greedy and the other way round) are applied as the pattern is read. Lookarounds,
// backreferences and \u are not RE2 and are refused in Go's words.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { compilePattern } from './regex-split/translate.js';

const NAME = 'regex.split';

defineBuiltin(NAME, {
  fn(args) {
    const pattern = operandOf(NAME, 1, args[0], 'string');
    const text = operandOf(NAME, 2, args[1], 'string');
    const regex = compilePattern(NAME, pattern);
    // Go's Split: a non-empty expression on the empty string is [""], whatever it would match.
    if (pattern.length > 0 && text.length === 0) return arrayOf(['']);
    // Go's allMatches walk, collecting each accepted match's [start, end).
    const matches = [];
    let pos = 0;
    let prevMatchEnd = -1;
    while (pos <= text.length) {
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
      if (accept) matches.push([match.index, end]);
    }
    // Go's Split over those matches: the piece before a match is kept unless the match ends at 0
    // (an empty match at the start), and the tail is kept unless the last match starts at the end.
    const out = [];
    let beg = 0;
    let end = 0;
    for (const [start, matchEnd] of matches) {
      end = start;
      if (matchEnd !== 0) out.push(text.slice(beg, end));
      beg = matchEnd;
    }
    if (end !== text.length) out.push(text.slice(beg));
    return arrayOf(out);
  },
});
