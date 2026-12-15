// L077-regex-template: regex.template_match(template, value, delimiter_start, delimiter_end). Its row is in
// DESIGN.md "Leaves".
//
// The template is glob-like: text outside a delimiter pair is literal (regexp.QuoteMeta in OPA's terms, so a
// `.` there matches only a dot), and each delimiter-enclosed segment is a regular expression. The whole
// value must match, anchored at both ends: regex.template_match("urn:foo:{.*}", "urn:foo:bar:baz", "{", "}")
// is true, and no prefix or suffix may be left over. A segment ends at the first closing delimiter, so
// delimiters do not nest, and a closing delimiter with no segment open is literal text, as is an opening
// delimiter with no closing delimiter after it (the rest of the template is then literal). The delimiters
// may be several characters, and may be the same string, in which case occurrences alternate open/close.
// An empty delimiter is a builtin error.
//
// The parent leaf L073-re2 (compileRegex) has not landed in this tree, so the enclosed segments are compiled
// here by a self-contained RE2-to-JavaScript translation: alternation, groups (capturing, (?:...),
// (?P<name>...) and (?<name>...), all non-capturing in the output since only the boolean matters), the
// flags i, m, s, U and x in both (?flags) and (?flags:...) forms, greedy and lazy repetition (including
// {n}, {n,} and {n,m}, at most 1000 as in Go), character classes with ranges, negation, the POSIX classes
// [[:alpha:]] and friends (and their [[:^alpha:]] negations), \d \D \s \S \w \W with Go's ASCII meanings,
// \p and \P Unicode categories and scripts, \A, \z, \b, \B, ^ and $ (line anchors only under m), \Q...\E
// literal quoting, and the \a \f \t \n \r \v, \xHH, \x{...} and octal escapes. The result is a RegExp with
// the v flag, so classes match whole code points and a complemented class can sit inside a larger class.
// A segment Go's regexp/syntax would reject is a builtin error in Go's words. RE2 has no backreferences or
// lookaround, and neither does this: (?=...) is such an error (and \1 is an octal escape, not a backreference). Matching itself is JavaScript's
// backtracking, not RE2's automaton, so a pathological segment can be slow where Go's would not.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { translateSegment } from './regex-template/translate.js';

const NAME = 'regex.template_match';

// regexp.QuoteMeta, for the literal text between segments: every metacharacter escaped.
const quoteMeta = (text) => text.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&');

// The whole template as an anchored JavaScript pattern: literal text quoted, segments translated.
function templatePattern(template, open, close) {
  let pattern = '^';
  let rest = template;
  for (;;) {
    const at = rest.indexOf(open);
    if (at < 0) return `${pattern}${quoteMeta(rest)}$`;
    const after = rest.slice(at + open.length);
    const end = after.indexOf(close);
    if (end < 0) return `${pattern}${quoteMeta(rest)}$`; // no closing delimiter: all literal
    pattern += `${quoteMeta(rest.slice(0, at))}(?:${translateSegment(after.slice(0, end))})`;
    rest = after.slice(end + close.length);
  }
}

defineBuiltin(NAME, {
  fn(args) {
    const template = operandOf(NAME, 1, args[0], 'string');
    const value = operandOf(NAME, 2, args[1], 'string');
    const open = operandOf(NAME, 3, args[2], 'string');
    const close = operandOf(NAME, 4, args[3], 'string');
    if (open === '' || close === '') throw builtinError(NAME, 'empty delimiter');
    let regex;
    try {
      regex = new RegExp(templatePattern(template, open, close), 'v');
    } catch (err) {
      if (err && err.name === 'RegoError') throw err;
      throw builtinError(NAME, `error parsing regexp: ${err.message}`);
    }
    return regex.test(value);
  },
});
