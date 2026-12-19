// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match, regex.is_valid. Its row is
// in DESIGN.md "Leaves".
//
// Go's regexp over regexp/syntax with the Perl flags: the parser (re2/parse.js, re2/escape.js), Simplify and the
// compiler (re2/compile.js) and the NFA (re2/machine.js). regex.match(pattern, value) is MatchString;
// regex.is_valid(pattern) is whether syntax.Parse accepts it (false for a non-string). A bad pattern is the calling
// builtin's eval_builtin_error with Go's message: `error parsing regexp: <code>: `<expr>``.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { compileProgram, simplify } from './re2/compile.js';
import { RegexSyntaxError } from './re2/escape.js';
import { execute } from './re2/machine.js';
import { parseRegex } from './re2/parse.js';

const MATCH = 'regex.match';
const CACHE_MAX = 256;
const cache = new Map();

// widthAt: the UTF-16 length of the code point at `pos` of `text`, 1 past its end (Go: a rune or one byte).
const widthAt = (text, pos) => (pos < text.length && text.codePointAt(pos) > 0xffff ? 2 : 1);

// findAll: Go's allMatches: the non-overlapping matches from the start, at most `limit` of them (all when negative);
// an empty match right after the previous match is skipped, and the search moves one code point past one.
function findAll(exec, text, limit) {
  const n = limit < 0 ? text.length + 1 : limit;
  const out = [];
  let pos = 0;
  let prevEnd = -1;
  while (out.length < n && pos <= text.length) {
    const m = exec(text, pos);
    if (m === null) break;
    let accept = true;
    if (m[1] === pos) {
      if (m[0] === prevEnd) accept = false;
      pos += widthAt(text, pos);
    } else {
      pos = m[1];
    }
    prevEnd = m[1];
    if (accept) out.push(m);
  }
  return out;
}

// build: the compiled form of `pattern` as {ok}, or {error} with Go's message.
function build(pattern) {
  try {
    const parsed = parseRegex(pattern);
    const prog = compileProgram(simplify(parsed.re), parsed.numCap);
    const exec = (text, from = 0) => execute(prog, text, from);
    const all = (text, limit) => findAll(exec, text, limit);
    return { ok: Object.freeze({ exec, findAll: all, numCap: parsed.numCap, names: parsed.names }) };
  } catch (e) {
    if (e instanceof RegexSyntaxError) return { error: e.message };
    throw e;
  }
}

// cached: the {ok} or {error} of `pattern`, kept as OPA keeps its compiled patterns.
function cached(pattern) {
  let entry = cache.get(pattern);
  if (entry === undefined) {
    if (cache.size >= CACHE_MAX) cache.clear();
    entry = build(pattern);
    cache.set(pattern, entry);
  }
  return entry;
}

/**
 * The compiled regular expression `pattern` (Go's regexp.Compile): {exec(text, from), findAll(text, limit), numCap,
 * names}. exec gives the leftmost-first match from `from` as capture positions (UTF-16 indices, -1 unset) or null;
 * findAll the matches Go's FindAll walks. A pattern Go rejects throws the eval_builtin_error of the builtin `name`
 * with Go's message.
 */
export function compileRegex(pattern, name = MATCH) {
  const entry = cached(pattern);
  if (entry.error !== undefined) throw builtinError(name, entry.error);
  return entry.ok;
}

defineBuiltin(MATCH, {
  fn: ([pattern, value]) => {
    const p = operandOf(MATCH, 1, pattern, 'string');
    const s = operandOf(MATCH, 2, value, 'string');
    return compileRegex(p, MATCH).exec(s, 0) !== null;
  },
});

defineBuiltin('regex.is_valid', {
  fn: ([pattern]) => isString(pattern) && cached(pattern).error === undefined,
});
