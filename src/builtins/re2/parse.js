// L073-re2: the parser of Go's regexp/syntax in its Perl mode (syntax.Parse(pattern, syntax.Perl)): a stack of
// parsed pieces, operators applied as they are read, the same checks in the same order, so the same error over the
// same piece of the pattern.
//
// A node is {op, ...}: `lit` {runes, fold}, `class` {cls}, `any`, `anynl` (any but a newline), the empty-width `bol
// eol bot eot wb nwb`, `empty`, `cap` {cap, sub}, `star plus quest` {sub, lazy}, `repeat` {min, max, sub, lazy},
// `concat` and `alt` {sub}. The pseudo nodes `lparen` and `vbar` live on the stack only. Left out of Go's parser,
// since they change no answer: the factoring of alternations and the merging of one-character alternatives.
//
// Follows Go's regexp/syntax (parse.go): Copyright 2011 The Go Authors. All rights reserved. Use of this source code
// is governed by a BSD-style license, reproduced at the end of error.js.

import { escapeClass, parseClass } from './class.js';
import { ERR, fail, widthOf } from './error.js';
import { parseEscape } from './escape.js';
import { groupOrFlags } from './group.js';
import { FLAG, newNode, Parser } from './tree.js';
import { orbitOf } from './unicode.js';

const MAX_REPEAT = 1000;

/** Go's maybeConcat: the two literals on top of the stack, when they fold alike, become one. */
function mergeLiterals(p) {
  const n = p.stack.length;
  if (n < 2) return;
  const [below, top] = [p.stack[n - 2], p.stack[n - 1]];
  if (below.op !== 'lit' || top.op !== 'lit' || below.fold !== top.fold) return;
  below.runes.push(...top.runes);
  below.size = below.runes.length;
  p.stack.pop();
}

/** Pushes a node, after the literals below it are merged. */
export function push(p, node) {
  mergeLiterals(p);
  p.stack.push(node);
  return node;
}

/** Pushes the literal of one character; under `(?i)` the least member of its orbit stands for it. */
function literal(p, rune) {
  push(p, newNode(p, 'lit', { runes: [p.fold ? Math.min(...orbitOf(rune)) : rune], fold: p.fold }));
}

/** The nodes above the topmost `(` or `|`, taken off the stack. */
function popPieces(p) {
  let i = p.stack.length;
  while (i > 0 && p.stack[i - 1].op !== 'lparen' && p.stack[i - 1].op !== 'vbar') i -= 1;
  return p.stack.splice(i);
}

/** Go's collapse: one node of `op` over the pieces, pieces of the same op hoisted; a single piece is itself. */
function collapse(p, pieces, op) {
  if (pieces.length === 1) return pieces[0];
  const sub = pieces.flatMap((piece) => (piece.op === op ? piece.sub : [piece]));
  return newNode(p, op, { sub });
}

/** Go's concat: the pieces above the topmost `(` or `|` become their concatenation (none: the empty match). */
function concat(p) {
  mergeLiterals(p);
  const pieces = popPieces(p);
  push(p, pieces.length === 0 ? newNode(p, 'empty') : collapse(p, pieces, 'concat'));
}

/** Go's alternate: the pieces above the topmost `(` become their alternation. */
function alternate(p) {
  push(p, collapse(p, popPieces(p), 'alt'));
}

/** Go's swapVerticalBar: a piece that sits above a `|` goes below it. */
function swapVerticalBar(p) {
  const n = p.stack.length;
  if (n < 2 || p.stack[n - 2].op !== 'vbar') return false;
  [p.stack[n - 2], p.stack[n - 1]] = [p.stack[n - 1], p.stack[n - 2]];
  return true;
}

/** What `)` and the end of the pattern do first: close the concatenation and the alternation in progress. */
function closeAlternation(p) {
  concat(p);
  if (swapVerticalBar(p)) p.stack.pop();
  alternate(p);
}

function verticalBar(p, t) {
  concat(p);
  if (!swapVerticalBar(p)) push(p, newNode(p, 'vbar'));
  return t + 1;
}

function rightParen(p, t) {
  closeAlternation(p);
  if (p.stack.length < 2) fail(ERR.unexpectedParen, p.s);
  const inner = p.stack.pop();
  const open = p.stack.pop();
  if (open.op !== 'lparen') fail(ERR.unexpectedParen, p.s);
  p.flags = open.flags;
  push(p, open.cap === 0 ? inner : newNode(p, 'cap', { cap: open.cap, sub: [inner] }));
  return t + 1;
}

function leftParen(p, t) {
  if (p.s[t + 1] === '?') return groupOrFlags(p, t, push);
  p.numCap += 1;
  p.names.push('');
  push(p, newNode(p, 'lparen', { cap: p.numCap, flags: p.flags }));
  return t + 1;
}

/** Go's repeatIsValid: no nesting of counted repetitions repeats its innermost piece more than `n` times. */
function repeatIsValid(node, n) {
  let left = n;
  if (node.op === 'repeat') {
    const m = node.max < 0 ? node.min : node.max;
    if (node.max === 0) return true;
    if (m > left) return false;
    if (m > 0) left = Math.floor(left / m);
  }
  return (node.sub ?? []).every((sub) => repeatIsValid(sub, left));
}

/**
 * Go's repeat: the piece on top of the stack repeated by `op`. `before` is the index of the operator, `after` the
 * index behind it; a `?` there makes the repetition lazy (under `(?U)`, greedy). Returns the index to go on from.
 */
function repeat(p, op, min, max, before, after) {
  const s = p.s;
  let next = after;
  let lazy = (p.flags & FLAG.nonGreedy) !== 0;
  if (s[next] === '?') {
    next += 1;
    lazy = !lazy;
  }
  if (p.lastRepeat >= 0) fail(ERR.repeatOp, s.slice(p.lastRepeat, next));
  const n = p.stack.length;
  if (n === 0 || p.stack[n - 1].op === 'lparen' || p.stack[n - 1].op === 'vbar') {
    fail(ERR.missingRepeatArgument, s.slice(before, next));
  }
  const node = newNode(p, op, { min, max, lazy, sub: [p.stack[n - 1]] });
  p.stack[n - 1] = node;
  if (op === 'repeat' && (min >= 2 || max >= 2) && !repeatIsValid(node, MAX_REPEAT)) {
    fail(ERR.repeatSize, s.slice(before, next));
  }
  p.repeat = before;
  return next;
}

/** Go's parseInt at `t`: {n, next}; no digits or a leading zero is undefined, a number too big is n = -1. */
function parseCount(s, t) {
  const isDigit = (ch) => ch !== undefined && ch >= '0' && ch <= '9';
  if (!isDigit(s[t]) || (s[t] === '0' && isDigit(s[t + 1]))) return undefined;
  let next = t;
  while (isDigit(s[next])) next += 1;
  let n = 0;
  for (let i = t; i < next; i += 1) {
    if (n >= 1e8) return { n: -1, next };
    n = n * 10 + Number(s[i]);
  }
  return { n, next };
}

/** Go's parseRepeat at a `{`: {min, max, next} for `{n}`, `{n,}` (max -1), `{n,m}`, or undefined. */
function parseRepeat(s, at) {
  const low = parseCount(s, at + 1);
  if (low === undefined) return undefined;
  let { n: min, next: t } = low;
  let max = min;
  if (s[t] === ',') {
    t += 1;
    if (s[t] === '}') max = -1;
    else {
      const high = parseCount(s, t);
      if (high === undefined) return undefined;
      ({ n: max, next: t } = high);
      if (max < 0) min = -1;
    }
  }
  return s[t] === '}' ? { min, max, next: t + 1 } : undefined;
}

function brace(p, t) {
  const counts = parseRepeat(p.s, t);
  if (counts === undefined) {
    literal(p, 0x7b);
    return t + 1;
  }
  const { min, max, next } = counts;
  if (min < 0 || min > MAX_REPEAT || max > MAX_REPEAT || (max >= 0 && min > max)) {
    fail(ERR.repeatSize, p.s.slice(t, next));
  }
  return repeat(p, 'repeat', min, max, t, next);
}

/** `\Q...\E`: every character between them a literal; with no `\E`, to the end of the pattern. */
function quoted(p, t) {
  const s = p.s;
  const found = s.indexOf('\\E', t + 2);
  const end = found < 0 ? s.length : found;
  for (let i = t + 2; i < end; ) {
    const rune = s.codePointAt(i);
    literal(p, rune);
    i += widthOf(rune);
  }
  return found < 0 ? s.length : found + 2;
}

const EMPTY_WIDTH = new Map([['A', 'bot'], ['b', 'wb'], ['B', 'nwb'], ['z', 'eot']]);

function backslash(p, t) {
  const s = p.s;
  const letter = s[t + 1];
  if (EMPTY_WIDTH.has(letter)) {
    push(p, newNode(p, EMPTY_WIDTH.get(letter)));
    return t + 2;
  }
  if (letter === 'C') fail(ERR.escape, s.slice(t, t + 2));
  if (letter === 'Q') return quoted(p, t);
  const found = escapeClass(p, t);
  if (found !== undefined) {
    push(p, newNode(p, 'class', { cls: found.cls }));
    return found.next;
  }
  const { rune, next } = parseEscape(s, t);
  literal(p, rune);
  return next;
}

/** A handler of one character that pushes one node chosen by the flags in force. */
const flagged = (flag, on, off) => (p, t) => {
  push(p, newNode(p, (p.flags & flag) !== 0 ? on : off));
  return t + 1;
};

const HANDLERS = new Map([
  ['(', leftParen],
  [')', rightParen],
  ['|', verticalBar],
  ['^', flagged(FLAG.oneLine, 'bot', 'bol')],
  ['$', flagged(FLAG.oneLine, 'eot', 'eol')],
  ['.', flagged(FLAG.dotNL, 'any', 'anynl')],
  ['[', (p, t) => {
    const { cls, next } = parseClass(p, t);
    push(p, newNode(p, 'class', { cls }));
    return next;
  }],
  ['*', (p, t) => repeat(p, 'star', 0, -1, t, t + 1)],
  ['+', (p, t) => repeat(p, 'plus', 1, -1, t, t + 1)],
  ['?', (p, t) => repeat(p, 'quest', 0, 1, t, t + 1)],
  ['{', brace],
  ['\\', backslash],
]);

/** Go's syntax.Parse(pattern, syntax.Perl): {tree, groups, names}, or a PatternError of Go's message. */
export function parse(pattern) {
  const p = new Parser(pattern);
  let t = 0;
  while (t < pattern.length) {
    p.repeat = -1;
    const handler = HANDLERS.get(pattern[t]);
    if (handler !== undefined) t = handler(p, t);
    else {
      const rune = pattern.codePointAt(t);
      literal(p, rune);
      t += widthOf(rune);
    }
    p.lastRepeat = p.repeat;
  }
  closeAlternation(p);
  if (p.stack.length !== 1) fail(ERR.missingParen, pattern);
  return { tree: p.stack[0], groups: p.numCap, names: p.names };
}
