// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match, regex.is_valid. Its row is
// in DESIGN.md "Leaves". The seed's stub: everything it registers and exports throws this leaf's not-implemented
// RegoError; the leaf's pull request replaces it whole.
//
// regex.match on a bad pattern is OPA's eval_builtin_error `regex.match: error parsing regexp: ...` (non-strict:
// the call is undefined; strict: the error surfaces); regex.is_valid returns false for a non-string operand and
// for a bad pattern, and never throws. A wrong operand type of regex.match is eval_type_error, via operandOf.

import { CODES, RegoError } from '../core/errors.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compileProgram } from './re2/compile.js';
import { parsePattern } from './re2/parser.js';
import { execProgram } from './re2/vm.js';

// compileRegex(pattern): the compiled RE2 program of `pattern` ({exec(text, from)}), or a RegoError of Go's parse
// message. exec returns {start, end, groups} in UTF-16 offsets (groups[0] the whole match, an unmatched group
// null), or null; `from` is a UTF-16 index, 0 when absent.
export function compileRegex(pattern) {
  const { node, groups } = parsePattern(pattern);
  const prog = compileProgram(node);
  const exec = (text, from = 0) => execProgram(prog, groups, text, from);
  return { exec };
}

function isParseError(err) {
  return err instanceof RegoError && err.code === CODES.evalBuiltin;
}

defineBuiltin('regex.match', {
  fn: ([pattern, text]) => {
    operandOf('regex.match', 1, pattern, 'string');
    operandOf('regex.match', 2, text, 'string');
    try {
      return compileRegex(pattern).exec(text, 0) !== null;
    } catch (err) {
      if (isParseError(err)) throw builtinError('regex.match', err.message);
      throw err;
    }
  },
});

defineBuiltin('regex.is_valid', {
  fn: ([pattern]) => {
    if (typeof pattern !== 'string') return false;
    try {
      compileRegex(pattern);
      return true;
    } catch (err) {
      if (isParseError(err)) return false;
      throw err;
    }
  },
});
