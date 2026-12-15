// L076-regex-replace: regex.replace(string, pattern, replacement). Its row is in DESIGN.md "Leaves".
//
// Go's regexp.ReplaceAllString: every non-overlapping match of pattern in string, left to right, is
// replaced by replacement with $ expansion (regexp.Expand): $1 and ${1} name a capture group by number,
// $name and ${name} by name, $0 the whole match, and $$ a literal $. A name is the longest run of
// letters, digits and underscores after the $, so $1W names group "1W" (no such group: empty), while
// ${1}W is group 1 then W. A reference to a group that does not exist or did not match is empty, and a
// $ followed by no name and no { is literal text. Empty matches count: they are replaced between
// characters and at both ends, advancing one code point, except an empty match abutting the previous
// match is skipped, as in Go.
//
// The parent leaf L073-re2 (compileRegex) has not landed in this tree, so the pattern is compiled here
// by a self-contained RE2-to-JavaScript translation (./regex-replace/): alternation, capturing and
// named groups, (?:...), flags i, m, s, U and x in (?flags) and (?flags:...) forms, greedy/lazy
// repetition ({n,m} at most 1000), classes with POSIX [[:alpha:]] forms, ASCII \d \s \w and negations,
// \p/\P Unicode classes, \A \z \b \B, ^/$ (line anchors only under m), \Q...\E and the usual escapes,
// compiled with the JS v flag. A pattern Go's regexp/syntax would reject is a builtin error in Go's
// words. Matching is JavaScript backtracking, not RE2's automaton, so a pathological pattern can be
// slow where Go's would not.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { translatePattern } from './regex-replace/translate.js';

const NAME = 'regex.replace';

// One $ reference at the head of `rest` (which starts just after the $): {name, length} or null when
// the $ is literal. $$ is the name "$", which expand() writes as a literal dollar.
function reference(rest) {
  if (rest.startsWith('$')) return { name: '$', length: 1 };
  if (rest.startsWith('{')) {
    const end = rest.indexOf('}');
    if (end > 1 && /^[A-Za-z0-9_]+$/.test(rest.slice(1, end))) {
      return { name: rest.slice(1, end), length: end + 1 };
    }
    return null;
  }
  const match = /^[A-Za-z0-9_]+/.exec(rest);
  return match ? { name: match[0], length: match[0].length } : null;
}

// replacement with $ expansion against one match: groups[0] is the whole match, names[i] the name of
// group i+1 or null. Unknown, out-of-range and unmatched groups are empty.
function expand(replacement, groups, names) {
  let out = '';
  let i = 0;
  while (i < replacement.length) {
    const dollar = replacement.indexOf('$', i);
    if (dollar < 0) return out + replacement.slice(i);
    out += replacement.slice(i, dollar);
    const ref = reference(replacement.slice(dollar + 1));
    if (ref === null) {
      out += '$';
      i = dollar + 1;
      continue;
    }
    i = dollar + 1 + ref.length;
    if (ref.name === '$') {
      out += '$';
    } else if (/^\d+$/.test(ref.name)) {
      out += groups[Number(ref.name)] ?? '';
    } else {
      const at = names.indexOf(ref.name);
      out += at < 0 ? '' : groups[at + 1] ?? '';
    }
  }
  return out;
}

defineBuiltin(NAME, {
  fn(args) {
    const string = operandOf(NAME, 1, args[0], 'string');
    const pattern = operandOf(NAME, 2, args[1], 'string');
    const replacement = operandOf(NAME, 3, args[2], 'string');
    let regex;
    let names;
    try {
      const translated = translatePattern(pattern);
      names = translated.names;
      regex = new RegExp(translated.source, 'gv');
    } catch (err) {
      if (err && err.name === 'RegoError') throw err;
      throw builtinError(NAME, `error parsing regexp: ${err.message}`);
    }
    let out = '';
    let copied = 0;
    let prevEnd = -1;
    for (;;) {
      const match = regex.exec(string);
      if (match === null) break;
      const start = match.index;
      const end = start + match[0].length;
      if (end === start && end === prevEnd) {
        if (end >= string.length) break;
        regex.lastIndex = end + String.fromCodePoint(string.codePointAt(end)).length;
        continue;
      }
      out += string.slice(copied, start) + expand(replacement, match, names);
      copied = end;
      prevEnd = end;
      if (end === start) {
        if (end >= string.length) break;
        regex.lastIndex = end + String.fromCodePoint(string.codePointAt(end)).length;
      }
    }
    return out + string.slice(copied);
  },
});
