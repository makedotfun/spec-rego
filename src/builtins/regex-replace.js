// L076-regex-replace: regex.replace with Go's $1 and ${name} expansion. Its row is in
// DESIGN.md "Leaves".
//
// OPA's v1/topdown/regex.go (builtinRegexReplace): operand 1 is the base string, operand 2 the
// pattern, operand 3 the replacement template. Go's ReplaceAllString finds all non-overlapping
// matches and expands $name, ${name}, $1 and $$ over each match; the result is the base string
// unchanged when there was nothing to replace.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { compileFor } from './re2.js';

defineBuiltin('regex.replace', {
  fn: ([base, pattern, value]) => {
    const name = 'regex.replace';
    if (!isString(base)) throw operandTypeError(name, 1, base, 'string');
    if (!isString(pattern)) throw operandTypeError(name, 2, pattern, 'string');
    if (!isString(value)) throw operandTypeError(name, 3, value, 'string');
    const re = compileFor(name, pattern);
    const out = re.replaceAll(base, value);
    return out === base ? base : out;
  },
});
