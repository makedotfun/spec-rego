// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match,
// regex.is_valid. Its row is in DESIGN.md "Leaves".
//
// compileRegex(pattern) is the export the regex leaves below this one build on. It answers the
// compiled pattern, or throws a RegoError (code eval_builtin_error) carrying Go's parse message
// whole ("error parsing regexp: missing closing ]: `[a-`"); a builtin catches it and rethrows it
// under its own name with builtinError, as OPA reports it. The compiled pattern is
//   {pattern, groupCount, numSubexp, names, groupNames, exec(text, from), test(text)}
// where names[0] is '' and names[i] is capture group i's name ('' when unnamed), and
// exec(text, from = 0) is the leftmost-first match at or after the UTF-16 offset `from`
// (assertions still see the whole text), or null. A match is
//   {text, index, end, cpIndex, cpEnd, groups, submatches, indices, names}
// index/end are UTF-16 offsets into the text (so text.slice(index, end) is the match),
// cpIndex/cpEnd the same span in code points, groups[i] is capture group i + 1 as
// {text, index, end, cpIndex, cpEnd, name} with text null and offsets -1 when the group did not
// take part, submatches is [whole, group1, ...] with null for a group that did not take part,
// and indices is [[index, end], ...] in the same order with null likewise. Walking successive
// matches (find, split, replace) is the caller's: exec again from the last match's end, advancing
// one code point past an empty match, as Go's FindAll does.
//
// regex.is_valid answers false for a non-string and for a pattern Go refuses, never an error.
// regex.match checks both operands are strings, then compiles: a bad pattern is a builtin error,
// undefined unless strict. Compiled patterns are cached by their text, bounded, which changes no
// answer.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compileProgram } from './re2/compile.js';
import { codePointsOf, searchProgram } from './re2/exec.js';
import { parsePattern } from './re2/parse.js';

const CACHE_LIMIT = 512;
const cache = new Map();

function spanOf(text, offsets, caps, index, name) {
  const cpIndex = caps[2 * index];
  const cpEnd = caps[2 * index + 1];
  if (cpIndex < 0 || cpEnd < 0) {
    return { text: null, index: -1, end: -1, cpIndex: -1, cpEnd: -1, name };
  }
  const index16 = offsets[cpIndex];
  const end16 = offsets[cpEnd];
  return {
    text: text.slice(index16, end16), index: index16, end: end16, cpIndex, cpEnd, name,
  };
}

function matchOf(text, offsets, caps, names) {
  const whole = spanOf(text, offsets, caps, 0, '');
  const groups = names.slice(1).map((name, i) => spanOf(text, offsets, caps, i + 1, name));
  return {
    text: whole.text,
    index: whole.index,
    end: whole.end,
    cpIndex: whole.cpIndex,
    cpEnd: whole.cpEnd,
    groups,
    submatches: [whole.text, ...groups.map((group) => group.text)],
    indices: [[whole.index, whole.end],
      ...groups.map((group) => (group.text === null ? null : [group.index, group.end]))],
    names,
  };
}

function compiledOf(pattern) {
  const { ast, names } = parsePattern(pattern);
  const prog = compileProgram(ast, pattern);
  const groupCount = names.length - 1;
  const exec = (text, from = 0) => {
    const { cps, offsets } = codePointsOf(text);
    const at = Math.max(0, Math.min(Math.floor(from) || 0, text.length));
    let fromCp = offsets.findIndex((offset) => offset >= at);
    if (fromCp < 0) fromCp = cps.length;
    const caps = searchProgram(prog, groupCount, cps, fromCp);
    return caps === null ? null : matchOf(text, offsets, caps, names);
  };
  return Object.freeze({
    pattern,
    groupCount,
    numSubexp: groupCount,
    names,
    groupNames: names,
    exec,
    test: (text) => exec(text) !== null,
  });
}

/** compileRegex(pattern): the compiled RE2 program of `pattern`, or a RegoError of Go's parse message. */
export function compileRegex(pattern) {
  operandOf('regex', 1, pattern, 'string');
  const held = cache.get(pattern);
  if (held !== undefined) {
    if (held.error !== undefined) throw held.error;
    return held.compiled;
  }
  try {
    const compiled = compiledOf(pattern);
    if (pattern.length <= 4096) {
      if (cache.size >= CACHE_LIMIT) cache.clear();
      cache.set(pattern, { compiled });
    }
    return compiled;
  } catch (err) {
    if (pattern.length <= 4096 && err?.name === 'RegoError') {
      if (cache.size >= CACHE_LIMIT) cache.clear();
      cache.set(pattern, { error: err });
    }
    throw err;
  }
}

function regexMatch(args) {
  const pattern = operandOf('regex.match', 1, args[0], 'string');
  const text = operandOf('regex.match', 2, args[1], 'string');
  let compiled;
  try {
    compiled = compileRegex(pattern);
  } catch (err) {
    throw builtinError('regex.match', err.message);
  }
  return compiled.exec(text) !== null;
}

function regexIsValid(args) {
  if (typeof args[0] !== 'string') return false;
  try {
    compileRegex(args[0]);
    return true;
  } catch (err) {
    if (err?.name === 'RegoError') return false;
    throw err;
  }
}

defineBuiltin('regex.match', { fn: regexMatch });
defineBuiltin('regex.is_valid', { fn: regexIsValid });
