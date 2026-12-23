// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match, regex.is_valid. Its row is
// in DESIGN.md "Leaves".
//
// Go's regexp.Compile parses at Perl flags; parse.js is that parser (its errors are Go's, letter for
// letter), prog.js compiles the tree to a Thompson program and runs it as a Pike VM, so matching is
// leftmost-first with Go's captures and no backtracking blowup. regex.is_valid answers false for a
// non-string operand as OPA's does, where the other regex builtins refuse one.

import { CODES, regoError } from '../core/errors.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { GoParseError, parseRegex } from './re2/parse.js';
import { allMatches, compileProgram, execCompiled } from './re2/prog.js';

const cache = new Map();

/**
 * compileRegex(pattern): the compiled RE2 program of `pattern` ({exec(text, from), numGroups,
 * groupNames}), or a RegoError of Go's parse message. exec returns the leftmost-first match at or
 * after JS string index `from` as {start, end, groups} of JS string indices ([-1, -1] for a group
 * that did not participate), or null.
 */
export function compileRegex(pattern) {
  let compiled = cache.get(pattern);
  if (compiled === undefined) {
    try {
      compiled = compileProgram(parseRegex(pattern));
    } catch (err) {
      if (err instanceof GoParseError) throw regoError(CODES.evalBuiltin, err.goText);
      throw err;
    }
    compiled.exec = (text, from = 0) => execCompiled(compiled, text, from);
    cache.set(pattern, compiled);
  }
  return compiled;
}

/** Compiles `pattern` for the builtin `name`, whose error carries Go's parse message after its name. */
export function compileFor(name, pattern) {
  try {
    return compileRegex(pattern);
  } catch (err) {
    if (err instanceof Error && err.name === 'RegoError' && err.code === CODES.evalBuiltin) {
      throw builtinError(name, err.message);
    }
    throw err;
  }
}

/** Go's allMatches walk of `compiled` over `text` (see prog.js), for the regex leaves below this one. */
export function matchesOf(compiled, text, n) {
  return allMatches(compiled, text, n);
}

defineBuiltin('regex.match', {
  fn: ([pattern, value]) => {
    operandOf('regex.match', 1, pattern, 'string');
    operandOf('regex.match', 2, value, 'string');
    return compileFor('regex.match', pattern).exec(value) !== null;
  },
});

defineBuiltin('regex.is_valid', {
  fn: ([pattern]) => {
    if (typeof pattern !== 'string') return false;
    try {
      compileRegex(pattern);
      return true;
    } catch (err) {
      if (err instanceof Error && err.name === 'RegoError') return false;
      throw err;
    }
  },
});
