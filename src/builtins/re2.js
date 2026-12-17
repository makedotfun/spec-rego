// L073-re2: regex.match, regex.is_valid; exports compileRegex(pattern). Its row is in
// DESIGN.md "Leaves".
//
// OPA's v1/topdown/regex.go (builtinRegexMatch, builtinRegexIsValid) with Go's regexp package.
// ./re2/translate.js parses Go's Perl syntax into a JavaScript RegExp source (u flag), and
// ./re2/engine.js runs it with Go's leftmost-first match iteration and Go's expansion rules.
// A pattern Go rejects as invalid is builtinError `error parsing regexp: ...`.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { compileRegex } from './re2/engine.js';

export { compileRegex };

function stringArg(name, pos, value) {
  if (!isString(value)) throw operandTypeError(name, pos, value, 'string');
  return value;
}

export function compileFor(name, pattern) {
  try {
    return compileRegex(pattern);
  } catch (err) {
    throw builtinError(name, err.message);
  }
}

defineBuiltin('regex.is_valid', {
  fn: ([value]) => {
    if (!isString(value)) return false;
    try {
      compileRegex(value);
      return true;
    } catch {
      return false;
    }
  },
});

defineBuiltin('regex.match', {
  fn: ([pattern, text]) => {
    const name = 'regex.match';
    const pat = stringArg(name, 1, pattern);
    const str = stringArg(name, 2, text);
    return compileFor(name, pat).matchString(str);
  },
});
