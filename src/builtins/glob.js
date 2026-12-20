// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in DESIGN.md
// "Leaves".
//
// OPA's builtin (v1/topdown/glob.go) reads the pattern with builtins.StringOperand, the delimiters as null
// (none) or builtins.RuneSliceOperand -- an empty array means the default single dot -- and the string to
// match with StringOperand, in that order; then it compiles with gobwas/glob (v1.1.0 in OPA v1.23.0's
// go.mod) and returns the compile error as the builtin's failure. glob.quote_meta is gobwas's QuoteMeta: it
// escapes `* ? \ [ ] { }` and nothing else. The pattern machinery is in glob/lexer.js, glob/parse.js and
// glob/match.js.

import { builtinError, operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray } from '../core/value.js';
import { GlobSyntaxError, compileGlob, quoteMeta } from './glob/match.js';

const NAME = 'glob.match';

// builtins.RuneSliceOperand: every element a string of exactly one rune, refused in OPA's words otherwise.
function runeSliceOperand(delimiters) {
  const runes = [];
  for (const elem of delimiters) {
    if (typeof elem !== 'string') throw operandElementError(NAME, 2, delimiters, elem, 'string');
    const cps = [...elem];
    if (cps.length !== 1) throw operandElementError(NAME, 2, delimiters, elem, 'rune');
    runes.push(cps[0].codePointAt(0));
  }
  return runes;
}

// The delimiters as separator code points: null is none, an empty array the default dot.
function separatorsOf(delimiters) {
  if (delimiters === null) return [];
  if (!isArray(delimiters)) throw operandTypeError(NAME, 2, delimiters, 'array', 'null');
  const runes = runeSliceOperand(delimiters);
  return runes.length === 0 ? [0x2e] : runes;
}

function globMatch([pattern, delimiters, match]) {
  operandOf(NAME, 1, pattern, 'string');
  const separators = separatorsOf(delimiters);
  operandOf(NAME, 3, match, 'string');
  let matcher;
  try {
    matcher = compileGlob(pattern, separators);
  } catch (err) {
    if (err instanceof GlobSyntaxError) throw builtinError(NAME, err.message);
    throw err;
  }
  return matcher(match);
}

defineBuiltin('glob.match', { fn: globMatch });
defineBuiltin('glob.quote_meta', { fn: ([pattern]) => quoteMeta(operandOf('glob.quote_meta', 1, pattern, 'string')) });
