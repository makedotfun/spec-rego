// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match,
// regex.is_valid. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/regex.go) over Go's regexp: regex.match checks both operands are
// strings, then compiles the pattern; a pattern Go refuses is an eval_builtin_error carrying
// Go's message (`regex.match: error parsing regexp: ...`). regex.is_valid never errors: a
// non-string operand is simply false, as is a pattern that does not compile.
//
// The syntax is Go's, not JavaScript's: no backreferences or lookahead, \d\s\w and \b are ASCII
// only (\s is [\t\n\f\r ], without \v), . is any code point but \n, ^ and $ are the ends of the
// text unless (?m), $ never matches before a final newline, and the flags are i, m, s and U
// (ungreedy), scoped to their group. Matching is leftmost-first over code points, in linear
// time; see re2/parse.js for the grammar and its errors, re2/vm.js for the engine.

import { CODES, regoError } from '../core/errors.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { parseRegex } from './re2/parse.js';
import { compileProgram } from './re2/vm.js';

/**
 * compileRegex(pattern): the compiled RE2 program of `pattern`, or a RegoError
 * (eval_builtin_error) whose message is Go's parse message, `error parsing regexp: ...`; a
 * builtin that reports it prefixes its own name, as regex.match does below.
 *
 * The program is {pattern, groupNames, numGroups, exec}. groupNames[i] is capture group i's
 * name ('' when unnamed; group 0 is the whole match) and numGroups counts the capture groups.
 * exec(text, from) finds the leftmost-first match at or after the UTF-16 index `from` (default
 * 0), with ^, $, \A, \z and \b still seeing the whole text, and answers null or
 * {index, end, text, groups}: UTF-16 indices into text, groups[0] the whole match and
 * groups[i] capture group i as {index, end, text}, or null when it did not take part. Walking
 * successive matches is exec(text, end), stepping one code point past an empty match, as Go's
 * FindAll does.
 */
export function compileRegex(pattern) {
  let parsed;
  let program;
  try {
    parsed = parseRegex(pattern);
    program = compileProgram(parsed.root, parsed.groupNames, pattern);
  } catch (err) {
    throw regoError(CODES.evalBuiltin, err.message);
  }
  return {
    pattern,
    groupNames: parsed.groupNames,
    numGroups: parsed.groupNames.length - 1,
    exec: program.exec,
  };
}

defineBuiltin('regex.match', {
  fn: ([pattern, value]) => {
    const name = 'regex.match';
    operandOf(name, 1, pattern, 'string');
    operandOf(name, 2, value, 'string');
    let compiled;
    try {
      compiled = compileRegex(pattern);
    } catch (err) {
      throw builtinError(name, err.message);
    }
    return compiled.exec(value) !== null;
  },
});

defineBuiltin('regex.is_valid', {
  fn: ([pattern]) => {
    if (typeof pattern !== 'string') return false;
    try {
      compileRegex(pattern);
      return true;
    } catch {
      return false;
    }
  },
});
