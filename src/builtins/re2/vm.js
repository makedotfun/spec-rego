// L073-re2: the matcher (Go's regexp/exec.go, the NFA of machine.match, step and add): every thread of the program
// advances one character at a time, in priority order, so the time is the text's length times the program's size
// whatever the pattern. A thread is an instruction with the capture slots it has filled. At each position the
// start instruction joins the threads, below all of them, until some thread has matched; a thread that reaches the
// match instruction cuts off every thread below it. What is left when the threads run out is the leftmost match,
// and among the matches that start there the one a backtracking search would find first.
//
// Positions are indices of the text's UTF-16 code units; a step takes one code point.
//
// Follows Go's regexp (exec.go) and regexp/syntax (prog.go): Copyright 2011 The Go Authors. All rights reserved. Use
// of this source code is governed by a BSD-style license, reproduced at the end of error.js.

import { widthOf } from './error.js';
import { EMPTY, OP } from './compile.js';

const isWordChar = (cp) => (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || cp === 0x5f || (cp >= 0x61 && cp <= 0x7a);

/** Go's EmptyOpContext: the empty-width conditions that hold between the characters `before` and `after` (-1: none). */
function contextOf(before, after) {
  let bits = 0;
  if (before < 0) bits |= EMPTY.bot | EMPTY.bol;
  else if (before === 10) bits |= EMPTY.bol;
  if (after < 0) bits |= EMPTY.eot | EMPTY.eol;
  else if (after === 10) bits |= EMPTY.eol;
  return bits | (isWordChar(before) !== isWordChar(after) ? EMPTY.wb : EMPTY.nwb);
}

/** A thread list: the instructions in priority order with their captures, and a mark per instruction. */
function newQueue(size) {
  return { pcs: new Int32Array(size), caps: new Array(size), n: 0, mark: new Int32Array(size), gen: 1 };
}

function clear(q) {
  q.n = 0;
  q.gen += 1;
}

/**
 * Go's add: the threads reached from `pc` without taking a character, in priority order, each instruction once.
 * `caps` is never changed: a capture instruction goes on with a copy.
 */
function add(prog, q, pc0, pos, caps0, context) {
  const todo = [pc0, caps0];
  while (todo.length > 0) {
    let caps = todo.pop();
    let pc = todo.pop();
    while (pc !== 0 && q.mark[pc] !== q.gen) {
      q.mark[pc] = q.gen;
      const op = prog.op[pc];
      if (op === OP.match || op === OP.rune) {
        q.pcs[q.n] = pc;
        q.caps[q.n] = caps;
        q.n += 1;
        break;
      }
      if (op === OP.empty && (prog.arg[pc] & ~context) !== 0) break;
      if (op === OP.alt) todo.push(prog.arg[pc], caps);
      else if (op === OP.cap && caps !== undefined) {
        caps = caps.slice();
        caps[prog.arg[pc]] = pos;
      }
      pc = prog.out[pc];
    }
  }
}

/**
 * The leftmost-first match of `prog` in `text`, the search starting at index `from`. With `slots` > 0 the answer is
 * the array of that many capture indices (-1 where a group took no part), else `true`; `undefined` for no match.
 */
export function run(prog, text, from, slots) {
  const size = prog.op.length;
  let [runq, nextq] = [newQueue(size), newQueue(size)];
  let matched;
  let pos = from;
  let before = pos > 0 ? text.charCodeAt(pos - 1) : -1;
  let cp = pos < text.length ? text.codePointAt(pos) : -1;
  for (;;) {
    if (matched !== undefined && (runq.n === 0 || slots === 0)) break;
    const width = cp < 0 ? 0 : widthOf(cp);
    if (matched === undefined) {
      let caps;
      if (slots > 0) {
        caps = new Array(slots).fill(-1);
        caps[0] = pos;
      }
      add(prog, runq, prog.start, pos, caps, contextOf(before, cp));
    }
    const after = pos + width < text.length ? text.codePointAt(pos + width) : -1;
    const context = contextOf(cp, after);
    clear(nextq);
    for (let j = 0; j < runq.n; j += 1) {
      const pc = runq.pcs[j];
      if (prog.op[pc] === OP.match) {
        matched = true;
        if (slots > 0) {
          matched = runq.caps[j].slice();
          matched[1] = pos;
        }
        break;
      }
      if (cp >= 0 && prog.test[pc](cp)) add(prog, nextq, prog.out[pc], pos + width, runq.caps[j], context);
    }
    if (width === 0) break;
    [before, cp, pos] = [cp, after, pos + width];
    [runq, nextq] = [nextq, runq];
  }
  return matched;
}
