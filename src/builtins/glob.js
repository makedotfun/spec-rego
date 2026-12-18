// L079-glob: glob.match with delimiters (gobwas/glob v1.1.0 semantics) and glob.quote_meta. Its row is in
// DESIGN.md "Leaves".
//
// OPA's v1/topdown/glob.go delegates pattern compilation and matching to github.com/gobwas/glob v1.1.0 (with
// Globstar disabled). Operand 2 of glob.match distinguishes null (no delimiters at all) from an empty array []
// (defaults to the single delimiter "."), and validates every array element as a single-rune string in order.
// Syntax errors report UTF-8 byte offsets exactly as gobwas/glob's lexer does.
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors).

import { builtinError, operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';
import { isSpecialCode } from './glob/lexer.js';
import { matchGlob } from './glob/match.js';
import { compileGlob } from './glob/parse.js';

const DOT_DELIMITERS = Object.freeze([46]);

// Compiled patterns of one query, shared by every context derived in it: OPA keys them by the pattern, a dash and the
// delimiters run together, so a later call whose key reads the same gets the earlier call's pattern.
const compiledOf = new WeakMap();

function compile(pattern, delimiters, ctx) {
  let cache = compiledOf.get(ctx.builtinErrors);
  if (!cache) compiledOf.set(ctx.builtinErrors, cache = new Map());
  const key = `${pattern}-${String.fromCodePoint(...(delimiters ?? []))}`;
  let compiled = cache.get(key);
  if (compiled) return compiled;
  compiled = compileGlob(pattern, delimiters);
  if (compiled.error) throw builtinError('glob.match', compiled.error);
  cache.set(key, compiled);
  return compiled;
}

function readDelimiters(value) {
  if (value === null) return null;
  if (!isArray(value)) throw operandTypeError('glob.match', 2, value, 'array', 'null');
  const codes = [];
  for (const elem of value) {
    if (!isString(elem)) throw operandElementError('glob.match', 2, value, elem, 'string');
    const cp = elem.codePointAt(0);
    if (cp === undefined || (cp > 0xffff ? 2 : 1) !== elem.length) {
      throw operandElementError('glob.match', 2, value, elem, 'rune');
    }
    codes.push(cp);
  }
  return codes.length === 0 ? DOT_DELIMITERS : codes;
}

function globMatch([pattern, delimiters, text], { ctx }) {
  const pat = operandOf('glob.match', 1, pattern, 'string');
  const seps = readDelimiters(delimiters);
  const str = operandOf('glob.match', 3, text, 'string');
  return matchGlob(compile(pat, seps, ctx).pattern, str);
}

function globQuoteMeta([pattern]) {
  const s = operandOf('glob.quote_meta', 1, pattern, 'string');
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    if (isSpecialCode(s.charCodeAt(i))) out += '\\';
    out += s[i];
  }
  return out;
}

defineBuiltin('glob.match', { fn: globMatch });
defineBuiltin('glob.quote_meta', { fn: globQuoteMeta });
