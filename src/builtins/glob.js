// L079-glob: glob.match and glob.quote_meta. Their row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/glob.go: operand 1 is the pattern string, operand 2 is null (no
// delimiters) or an array of one-rune strings (an empty array means the default delimiter
// "."), operand 3 the string to match. The pattern syntax and error messages are
// gobwas/glob v1.1.0, compiled without Compiler.Globstar.

import { builtinError, operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';
import { compileGlob } from './glob/match.js';
import { GlobSyntaxError } from './glob/parse.js';

const SPECIALS = new Set([...'*?\\[]{}']);

function delimitersOf(value, name) {
  if (value === null) return [];
  if (!isArray(value)) throw operandTypeError(name, 2, value, 'array', 'null');
  const out = [];
  for (const item of value) {
    if (!isString(item)) throw operandElementError(name, 2, value, item, 'string');
    const runes = [...item];
    if (runes.length !== 1) throw operandElementError(name, 2, value, item, 'rune');
    out.push(runes[0]);
  }
  return out.length === 0 ? ['.'] : out;
}

defineBuiltin('glob.match', {
  fn: ([pattern, delimiters, match]) => {
    const name = 'glob.match';
    if (!isString(pattern)) throw operandTypeError(name, 1, pattern, 'string');
    const seps = delimitersOf(delimiters, name);
    if (!isString(match)) throw operandTypeError(name, 3, match, 'string');
    let re;
    try {
      re = compileGlob(pattern, seps);
    } catch (err) {
      if (err instanceof GlobSyntaxError) {
        throw builtinError(name, `glob: syntax error at ${err.offset}: ${err.reason}`);
      }
      throw err;
    }
    return re.test(match);
  },
});

defineBuiltin('glob.quote_meta', {
  fn: ([pattern]) => {
    const name = 'glob.quote_meta';
    if (!isString(pattern)) throw operandTypeError(name, 1, pattern, 'string');
    let out = '';
    for (const ch of pattern) out += SPECIALS.has(ch) ? `\\${ch}` : ch;
    return out;
  },
});
