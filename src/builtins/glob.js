// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in DESIGN.md "Leaves".
// OPA v1.23.0's topdown/glob.go is the authority: a null delimiters list means no separators, an
// empty one means the default separator ".", and each delimiter must be one rune; a malformed
// pattern is the compile error of gobwas/glob v1.1.0, reported here as eval_builtin_error.

import { builtinError, operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray } from '../core/value.js';
import { globMatch } from './glob/match.js';
import { quoteMeta } from './glob/quote.js';

const NAME = 'glob.match';
const QUOTE = 'glob.quote_meta';

// delimitersOf(value): the separator set of the delimiters operand: null is no separators, an
// empty array is the default separator ".", and every element must be a single rune.
function delimitersOf(value) {
  if (value === null) return new Set();
  if (!isArray(value)) throw operandTypeError(NAME, 2, value, 'array', 'null');
  const out = new Set();
  for (const d of value) {
    if (typeof d !== 'string') throw operandElementError(NAME, 2, value, d, 'string');
    if ([...d].length !== 1) throw operandElementError(NAME, 2, value, d, 'rune');
    out.add(d);
  }
  if (out.size === 0) out.add('.');
  return out;
}

// glob.match(pattern, delimiters, subject): whether the subject matches the pattern.
function matchFn([pattern, delimiters, subject]) {
  operandOf(NAME, 1, pattern, 'string');
  const separators = delimitersOf(delimiters);
  operandOf(NAME, 3, subject, 'string');
  try {
    return globMatch(pattern, separators, subject);
  } catch (err) {
    if (err.name === 'GlobSyntaxError') throw builtinError(NAME, err.message);
    throw err;
  }
}

// glob.quote_meta(pattern): the pattern matching the text literally.
function quoteFn([pattern]) {
  operandOf(QUOTE, 1, pattern, 'string');
  return quoteMeta(pattern);
}

defineBuiltin(NAME, { fn: matchFn });
defineBuiltin(QUOTE, { fn: quoteFn });
