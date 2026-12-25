// L073-re2: the RE2 engine, regex.match, regex.is_valid. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinRegexMatch and builtinRegexIsValid (topdown/regex.go) over Go's regexp package, which is ported here
// rather than mapped onto JavaScript's RegExp: Go's syntax and its parse errors (re2/parse.js, re2/class.js,
// re2/escape.js, re2/group.js), its program (re2/compile.js) and its matcher, which never backtracks (re2/vm.js).
//
//   - regex.is_valid(x) is whether x is a string that Go's parser accepts; an operand that is no string is false.
//   - regex.match(pattern, value) is whether the pattern matches anywhere in the value. A pattern the parser refuses
//     is eval_builtin_error `regex.match: error parsing regexp: <what>: `<the piece>``, Go's text.
//   - compileRegex(pattern), for the leaves that search and rewrite: the compiled pattern, or that same error with no
//     builtin's name before it (a RegoError). regexOf(name, pattern) is the same with the builtin's name before it.
//
// Follows OPA's regex builtins (v1/topdown/regex.go): Copyright 2016 The OPA Authors. All rights reserved. Use of this
// source code is governed by an Apache2 license that can be found in the LICENSE file (reproduced in NOTICE.md); and
// Go's regexp and regexp/syntax packages: Copyright 2009 The Go Authors. All rights reserved. Use of this source code
// is governed by a BSD-style license, reproduced at the end of re2/error.js.

import { CODES, regoError } from '../core/errors.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { compile } from './re2/compile.js';
import { PatternError, widthOf } from './re2/error.js';
import { parse } from './re2/parse.js';
import { run } from './re2/vm.js';

// OPA keeps 100 compiled patterns; so does this
const CACHE_MAX = 100;
const cache = new Map();

/**
 * Go's allMatches: the matches of the text from left to right, none overlapping, at most `limit` of them (all when
 * `limit` is negative). An empty match right behind the match before it is left out, and after an empty match the
 * search goes on one character further.
 */
function allMatches(exec, text, limit) {
  const found = [];
  let pos = 0;
  let previousEnd = -1;
  while ((limit < 0 || found.length < limit) && pos <= text.length) {
    const m = exec(text, pos);
    if (m === null) break;
    const [start, end] = m;
    const empty = end === pos;
    if (!empty) pos = end;
    else pos = pos < text.length ? pos + widthOf(text.codePointAt(pos)) : text.length + 1;
    if (!empty || start !== previousEnd) found.push(m);
    previousEnd = end;
  }
  return found;
}

/**
 * The compiled form of a pattern Go accepts; a PatternError otherwise. `exec(text, from)` is the leftmost match found
 * from index `from` on (what stands before `from` still counts for the anchors and the word boundaries): the start
 * and end index of the match and of each group, -1 twice for a group that took no part; null for none. `all(text,
 * limit)` is the matches as Go's FindAll walks them, each as `exec` gives it.
 */
function build(pattern) {
  const { tree, groups, names } = parse(pattern);
  const prog = compile(tree);
  const slots = 2 * (groups + 1);
  const exec = (text, from = 0) => run(prog, text, from, slots) ?? null;
  return Object.freeze({
    groups,
    names: Object.freeze(names),
    test: (text) => run(prog, text, 0, 0) === true,
    exec,
    all: (text, limit = -1) => allMatches(exec, text, limit),
  });
}

/**
 * compileRegex(pattern): {groups, names, test(text), exec(text, from), all(text, limit)} of a pattern, `names[i]` the
 * name of group i or ''. Throws the RegoError of Go's parse message for a pattern Go refuses.
 */
export function compileRegex(pattern) {
  const known = cache.get(pattern);
  if (known !== undefined) return known;
  let compiled;
  try {
    compiled = build(pattern);
  } catch (e) {
    if (e instanceof PatternError) throw regoError(CODES.evalBuiltin, e.message);
    throw e;
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(pattern, compiled);
  return compiled;
}

/** compileRegex(pattern) for the builtin `name`: a pattern Go refuses is eval_builtin_error `<name>: <Go's message>`. */
export function regexOf(name, pattern) {
  try {
    return compileRegex(pattern);
  } catch (e) {
    if (e.code === CODES.evalBuiltin) throw builtinError(name, e.message);
    throw e;
  }
}

defineBuiltin('regex.is_valid', {
  fn([pattern]) {
    if (!isString(pattern)) return false;
    try {
      parse(pattern);
    } catch (e) {
      if (e instanceof PatternError) return false;
      throw e;
    }
    return true;
  },
});

defineBuiltin('regex.match', {
  fn([pattern, value]) {
    operandOf('regex.match', 1, pattern, 'string');
    operandOf('regex.match', 2, value, 'string');
    return regexOf('regex.match', pattern).test(value);
  },
});
