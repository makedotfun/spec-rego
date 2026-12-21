// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinGlobMatch and builtinGlobQuoteMeta (topdown/glob.go) over github.com/gobwas/glob v1.1.0.
// glob.match(pattern, delimiters, match): the delimiters are null (no separator), an array of one-character strings
// (eval_type_error `operand 2 must be array of strings but got array containing <type>` / `... of runes ...` for a
// longer string) or `[]`, which means `.`; anything else is `operand 2 must be one of {array, null} but got <type>`.
// The pattern: `*` any run of non-separator characters, `**` any run at all, `?` one non-separator character,
// `[abc]` / `[a-z]` one character of the set or range, `[!...]` one character outside it, `{a,b}` alternatives (an
// empty one allowed), `\c` the literal c. A malformed pattern is eval_builtin_error `glob: syntax error at <byte
// offset>: <reason>`. glob.quote_meta escapes `* ? \ [ ] { }` with a backslash.

import { builtinError, operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';
import { matchGlob, parseGlob } from './glob/pattern.js';

const MATCH = 'glob.match';
const QUOTE = 'glob.quote_meta';
const SPECIAL = new Set(['*', '?', '\\', '[', ']', '{', '}']);

// Compiled patterns, by pattern text and separators, as OPA keeps its own cache.
const cache = new Map();

// separatorsOf: the delimiters operand as an array of code points (RuneSliceOperand), `.` when the array is empty.
function separatorsOf(value) {
  if (value === null) return [];
  if (!isArray(value)) throw operandTypeError(MATCH, 2, value, 'array', 'null');
  const seps = value.map((d) => {
    if (!isString(d)) throw operandElementError(MATCH, 2, value, d, 'string');
    const runes = Array.from(d);
    if (runes.length !== 1) throw operandElementError(MATCH, 2, value, d, 'rune');
    return runes[0];
  });
  return seps.length === 0 ? ['.'] : seps;
}

// byteOffset: the UTF-8 length of the first `count` code points of `chars`, as Go reports syntax error offsets.
function byteOffset(chars, count) {
  let bytes = 0;
  for (const ch of chars.slice(0, count)) {
    const cp = ch.codePointAt(0);
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

// compiled: the parsed pattern, a syntax fault as this builtin's eval_builtin_error.
function compiled(pattern, separators) {
  const key = `${pattern}\u0000${separators.join('')}`;
  if (!cache.has(key)) {
    const parsed = parseGlob(pattern);
    if (parsed.error !== undefined) {
      const offset = byteOffset(Array.from(pattern), parsed.error.at);
      throw builtinError(MATCH, `glob: syntax error at ${offset}: ${parsed.error.reason}`);
    }
    cache.set(key, parsed);
  }
  return cache.get(key);
}

defineBuiltin(MATCH, {
  fn: ([pattern, delimiters, text]) => {
    const p = operandOf(MATCH, 1, pattern, 'string');
    const separators = separatorsOf(delimiters);
    const s = operandOf(MATCH, 3, text, 'string');
    return matchGlob(compiled(p, separators), s, new Set(separators));
  },
});

defineBuiltin(QUOTE, {
  fn: ([v]) => Array.from(operandOf(QUOTE, 1, v, 'string')).map((c) => (SPECIAL.has(c) ? `\\${c}` : c)).join(''),
});
