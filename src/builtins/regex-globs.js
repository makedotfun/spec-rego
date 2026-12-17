// L078-regex-globs: regex.globs_match. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/regex.go (builtinGlobsMatch) calls
// github.com/yashtewari/glob-intersection.NonEmpty on the two strings, so the builtin
// reports whether the token-based glob languages of the two patterns share a non-empty
// string. Operand errors are checked first; pattern syntax errors are builtin errors in
// the library's exact words.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { nonEmpty } from './regex-globs/intersect.js';

defineBuiltin('regex.globs_match', {
  fn: ([first, second]) => {
    const name = 'regex.globs_match';
    if (!isString(first)) throw operandTypeError(name, 1, first, 'string');
    if (!isString(second)) throw operandTypeError(name, 2, second, 'string');
    try {
      return nonEmpty(first, second);
    } catch (err) {
      throw builtinError(name, err.message);
    }
  },
});
