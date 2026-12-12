// L073-re2: The RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match, regex.is_valid.
// The parser is re2/parse.js, the character classes re2/classes.js and the Pike VM re2/engine.js.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compileProgram } from './re2/engine.js';
import { parseRegex } from './re2/parse.js';

const cache = new Map();

/**
 * The compiled RE2 program of `pattern` ({exec(text, from), groupCount, groupNames}), or a RegoError carrying
 * Go's parse message. Compiled patterns are cached, as OPA caches them.
 */
export function compileRegex(pattern) {
  let compiled = cache.get(pattern);
  if (compiled === undefined) {
    compiled = compileProgram(pattern, parseRegex(pattern));
    if (cache.size >= 512) cache.clear();
    cache.set(pattern, compiled);
  }
  return compiled;
}

/** compileRegex with a parse error wrapped as the builtin `name`'s error, as OPA wraps it. */
export function compileFor(name, pattern) {
  try {
    return compileRegex(pattern);
  } catch (err) {
    throw builtinError(name, err.message);
  }
}

/**
 * The successive non-overlapping matches of a compiled pattern in `text`, at most `n` of them (all when n < 0,
 * none when n is 0), as Go's FindAll walks them: an empty match touching the previous match's end is passed over.
 */
export function findAllMatches(compiled, text, n) {
  const matches = [];
  if (n === 0) return matches;
  let pos = 0;
  let prevMatchEnd = -1;
  while (pos <= text.length && (n < 0 || matches.length < n)) {
    const match = compiled.exec(text, pos);
    if (match === null) break;
    const empty = match.index === match.end;
    const accept = !(empty && match.index === prevMatchEnd);
    if (empty) {
      if (pos < text.length) pos += String.fromCodePoint(text.codePointAt(pos)).length;
      else pos = text.length + 1;
    } else {
      pos = match.end;
    }
    prevMatchEnd = match.end;
    if (accept) matches.push(match);
  }
  return matches;
}

defineBuiltin('regex.match', {
  fn: ([pattern, value]) => {
    operandOf('regex.match', 1, pattern, 'string');
    operandOf('regex.match', 2, value, 'string');
    return compileFor('regex.match', pattern).exec(value, 0) !== null;
  },
});

defineBuiltin('regex.is_valid', {
  fn: ([pattern]) => {
    if (typeof pattern !== 'string') return false;
    try {
      compileRegex(pattern);
      return true;
    } catch {
      return false;
    }
  },
});
