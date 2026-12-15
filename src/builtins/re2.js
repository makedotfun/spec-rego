// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match, regex.is_valid.
// Its row is in DESIGN.md "Leaves".
//
// The pattern is translated to a JavaScript RegExp (v mode: code points, class set notation) whose
// leftmost-first order is RE2's, rewriting what differs (./re2/translate.js, ./re2/classes.js):
// (?P<name>..) and (?<name>..) captures (renamed, so duplicate names are fine), the flags i, m, s, U and
// x scoped as Go scopes them, ^ and $ as the text ends (the line ends under m, and $ is the end of the
// text, not before a final newline), \A and \z, \b and \B as ASCII word boundaries, . as [^\n] unless s,
// \d, \s (Go's, without \v) and \w and their complements as ASCII ranges, POSIX classes [:alpha:] and
// [:^alpha:] and nested classes and && intersection inside [...], \p{Greek} and friends as JavaScript
// property escapes, \x{..}, octal escapes and \a and friends, and \Q..\E as literals. What RE2 does not
// have (lookarounds, backreferences, \u, possessive quantifiers) is refused in Go's words:
// `error parsing regexp: <reason>: \`<fragment>\``, an eval_builtin_error under the builtin's name.
//
// regex.match(pattern, string) is whether the pattern matches anywhere in the string; a wrong operand
// type is an eval_type_error, a malformed pattern the builtin error above. regex.is_valid(pattern) is
// whether the pattern compiles, and false for a non-string operand rather than an error, as OPA has it.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compilePattern } from './re2/translate.js';

// compileRegex(pattern): the compiled RE2 program of `pattern`, or a RegoError of Go's parse message
// (bare, without a builtin's name). exec(text, from) is the leftmost-first match at or after the
// string index `from` (0 when absent), as an array of the whole match and its capture groups
// (undefined where a group did not take part), with `index` its starting index, `input` the text,
// `groups` the named groups by name and `groupNames` each group's name or null; null for no match.
// test(text) is whether it matches anywhere in text. Anchors and boundaries see the whole text,
// not just the part from `from`.
export function compileRegex(pattern) {
  const { regex, groupNames } = compilePattern(pattern);
  const exec = (text, from = 0) => {
    regex.lastIndex = from > 0 ? from : 0;
    const match = regex.exec(text);
    if (match === null) return null;
    const groups = {};
    groupNames.forEach((name, i) => {
      if (name !== null) groups[name] = match[i + 1];
    });
    const out = [...match];
    out.index = match.index;
    out.input = text;
    out.groups = groups;
    out.groupNames = [...groupNames];
    return out;
  };
  return { pattern, groupNames: [...groupNames], exec, test: (text) => exec(text) !== null };
}

function match([pattern, text]) {
  operandOf('regex.match', 1, pattern, 'string');
  operandOf('regex.match', 2, text, 'string');
  let compiled;
  try {
    compiled = compileRegex(pattern);
  } catch (err) {
    throw builtinError('regex.match', err.message);
  }
  return compiled.test(text);
}

function isValid([pattern]) {
  if (typeof pattern !== 'string') return false;
  try {
    compileRegex(pattern);
    return true;
  } catch {
    return false;
  }
}

defineBuiltin('regex.match', { fn: match });
defineBuiltin('regex.is_valid', { fn: isValid });
