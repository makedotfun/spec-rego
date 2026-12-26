// L073-re2: what follows `(?` (Go's parsePerlFlags): a named group `(?P<name>` or `(?<name>`, a change of flags
// `(?i)`, `(?-s)`, `(?im-U)`, or a group that captures nothing, with or without flags, `(?:` and `(?i:`.
//
// Follows Go's regexp/syntax (parse.go): Copyright 2011 The Go Authors. All rights reserved. Use of this source code
// is governed by a BSD-style license, reproduced at the end of error.js.

import { ERR, fail, widthOf } from './error.js';
import { FLAG, newNode } from './tree.js';

const NAME = /^[A-Za-z0-9_]+$/;
const ALL_FLAGS = FLAG.fold | FLAG.dotNL | FLAG.oneLine | FLAG.nonGreedy;
// the flags a letter sets; `m` clears oneLine instead
const SETS = new Map([['i', FLAG.fold], ['s', FLAG.dotNL], ['U', FLAG.nonGreedy]]);

/** A named group whose `(` is at `start` and whose name begins at `nameAt`: the index behind its `>`. */
function namedGroup(p, start, nameAt, push) {
  const s = p.s;
  const end = s.indexOf('>', start);
  if (end < 0) fail(ERR.namedCapture, s.slice(start));
  const name = s.slice(nameAt, end);
  if (!NAME.test(name)) fail(ERR.namedCapture, s.slice(start, end + 1));
  p.numCap += 1;
  p.names.push(name);
  push(p, newNode(p, 'lparen', { cap: p.numCap, flags: p.flags }));
  return end + 1;
}

/**
 * The `(?` at `start`: pushes what it opens (with `push`, the parser's own) and sets the flags; returns the index to
 * go on from. After a `-` the letters clear their flags: Go inverts the flags there and back at the end, and so does
 * this.
 */
export function groupOrFlags(p, start, push) {
  const s = p.s;
  const length = s.length - start;
  if (length > 4 && s[start + 2] === 'P' && s[start + 3] === '<') return namedGroup(p, start, start + 4, push);
  if (length > 3 && s[start + 2] === '<') return namedGroup(p, start, start + 3, push);
  let t = start + 2;
  let flags = p.flags;
  let negative = false;
  let sawFlag = false;
  while (t < s.length) {
    const cp = s.codePointAt(t);
    t += widthOf(cp);
    const ch = String.fromCodePoint(cp);
    if (SETS.has(ch) || ch === 'm') {
      flags = ch === 'm' ? flags & ~FLAG.oneLine : flags | SETS.get(ch);
      sawFlag = true;
    } else if (ch === '-' && !negative) {
      negative = true;
      flags = ~flags;
      sawFlag = false;
    } else if ((ch === ':' || ch === ')') && (!negative || sawFlag)) {
      if (ch === ':') push(p, newNode(p, 'lparen', { cap: 0, flags: p.flags }));
      p.flags = (negative ? ~flags : flags) & ALL_FLAGS;
      return t;
    } else break;
  }
  return fail(ERR.perlOp, s.slice(start, t));
}
