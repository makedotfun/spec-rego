// L073-re2: the parser's state and its nodes, with the two limits Go's parser keeps on a tree (checkLimits): a height
// of 1000 nodes, `expression nests too deeply`, and the size of the program the tree would compile to, 128 MB of
// instructions, `expression too large`. Go starts to count sizes only once the repetitions seen could reach the
// limit; a size is counted here for every node, which refuses the same patterns.
//
// Follows Go's regexp/syntax (parse.go): Copyright 2011 The Go Authors. All rights reserved. Use of this source code
// is governed by a BSD-style license, reproduced at the end of error.js.

import { ERR, fail } from './error.js';

/** The flags a pattern can switch: `(?i)`, `(?s)`, the absence of `(?m)`, `(?U)`. */
export const FLAG = Object.freeze({ fold: 1, dotNL: 2, oneLine: 4, nonGreedy: 8 });

const MAX_HEIGHT = 1000;
// Go's maxSize: 128 MB over 40 bytes an instruction
const MAX_SIZE = Math.floor((128 * 1024 * 1024) / 40);

export class Parser {
  constructor(pattern) {
    this.s = pattern;
    this.flags = FLAG.oneLine;
    this.stack = [];
    this.numCap = 0;
    this.names = [''];
    // the index of the repetition operator just read and of the one before it, -1 for none
    this.repeat = -1;
    this.lastRepeat = -1;
  }

  get fold() {
    return (this.flags & FLAG.fold) !== 0;
  }
}

const sum = (nodes) => nodes.reduce((total, node) => total + node.size, 0);

/** Go's calcSize of a counted repetition: `x{2,5}` is `xx(x(x(x)?)?)?`. */
function repeatSize(node) {
  const sub = node.sub[0].size;
  if (node.max !== -1) return node.max * sub + (node.max - node.min);
  return node.min === 0 ? 2 + sub : 1 + node.min * sub;
}

const SIZES = new Map([
  ['lit', (node) => node.runes.length],
  ['cap', (node) => 2 + node.sub[0].size],
  ['star', (node) => 2 + node.sub[0].size],
  ['plus', (node) => 1 + node.sub[0].size],
  ['quest', (node) => 1 + node.sub[0].size],
  ['concat', (node) => sum(node.sub)],
  ['alt', (node) => sum(node.sub) + node.sub.length - 1],
  ['repeat', repeatSize],
]);

/** A node of `op` with `fields`, sized and measured; a tree over either limit is Go's error over the whole pattern. */
export function newNode(p, op, fields = {}) {
  const node = { op, ...fields };
  const size = SIZES.get(op);
  node.size = Math.max(1, size === undefined ? 0 : size(node));
  node.height = 1 + (node.sub ?? []).reduce((most, sub) => Math.max(most, sub.height), 0);
  if (node.size > MAX_SIZE) fail(ERR.large, p.s);
  if (node.height > MAX_HEIGHT) fail(ERR.nestingDepth, p.s);
  return node;
}
