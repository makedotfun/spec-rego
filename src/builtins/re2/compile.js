// L073-re2: from the parse tree to the program the matcher runs (Go's Regexp.Simplify and syntax.Compile).
//
// A program is four parallel lists over its instructions: `op`, `out` (the next instruction), `arg` (an alternative's
// second branch, a capture's slot, an empty-width condition) and `test` (a rune instruction's test of a code point).
// Instruction 0 fails. An alternative tries `out` before `arg`: a greedy loop has its body on `out`, a lazy one on
// `arg`. As in Go, `x*` of an `x` that can match the empty text is compiled as `(x+)?`, a counted repetition is
// copies of its piece, `x{2,5}` as `xx(x(x(x)?)?)?`, and a star of a star of the same greed is the inner star.
//
// Follows Go's regexp/syntax (simplify.go, compile.go): Copyright 2011 The Go Authors. All rights reserved. Use of
// this source code is governed by a BSD-style license, reproduced at the end of error.js.

import { classTest } from './class.js';
import { orbitOf } from './unicode.js';

export const OP = Object.freeze({ fail: 0, match: 1, alt: 2, cap: 3, empty: 4, nop: 5, rune: 6 });
/** The empty-width conditions, as bits (Go's EmptyOp). */
export const EMPTY = Object.freeze({ bol: 1, eol: 2, bot: 4, eot: 8, wb: 16, nwb: 32 });

const EMPTY_MATCH = Object.freeze({ op: 'empty' });

/** Go's simplify1: `op` over an already simple piece; idempotent over the same op of the same greed. */
function unary(op, lazy, sub) {
  if (sub.op === 'empty' || (sub.op === op && sub.lazy === lazy)) return sub;
  return { op, lazy, sub: [sub] };
}

/** A counted repetition without its count. `chain` on a quest is that many more optional copies around `inner`. */
function simplifyRepeat(node) {
  const { min, max, lazy } = node;
  if (min === 0 && max === 0) return EMPTY_MATCH;
  const sub = simplify(node.sub[0]);
  if (max === -1) {
    if (min <= 1) return unary(min === 0 ? 'star' : 'plus', lazy, sub);
    return { op: 'concat', sub: [...Array(min - 1).fill(sub), unary('plus', lazy, sub)] };
  }
  if (min === 1 && max === 1) return sub;
  const pieces = Array(min).fill(sub);
  if (max > min) {
    const inner = unary('quest', lazy, sub);
    const suffix = max - min === 1 ? inner : { op: 'quest', lazy, sub: [sub], inner, chain: max - min - 1 };
    if (min === 0) return suffix;
    pieces.push(suffix);
  }
  return { op: 'concat', sub: pieces };
}

/** Go's Simplify: the same tree with no counted repetition left. */
function simplify(node) {
  if (node.op === 'repeat') return simplifyRepeat(node);
  if (node.op === 'star' || node.op === 'plus' || node.op === 'quest') {
    return unary(node.op, node.lazy, simplify(node.sub[0]));
  }
  if (node.sub === undefined) return node;
  return { ...node, sub: node.sub.map(simplify) };
}

class Compiler {
  constructor() {
    this.op = [OP.fail];
    this.out = [0];
    this.arg = [0];
    this.test = [undefined];
  }

  emit(op, arg = 0, test = undefined) {
    this.op.push(op);
    this.out.push(0);
    this.arg.push(arg);
    this.test.push(test);
    return this.op.length - 1;
  }

  /** Points every hole (an instruction's `out`, or its `arg` when the hole is odd) at `target`. */
  patch(holes, target) {
    for (const hole of holes) {
      if (hole % 2 === 1) this.arg[(hole - 1) / 2] = target;
      else this.out[hole / 2] = target;
    }
  }

  /** One instruction that goes on to whatever follows it. */
  step(op, arg, test) {
    const pc = this.emit(op, arg, test);
    return { i: pc, holes: [2 * pc], nullable: test === undefined };
  }

  cat(f1, f2) {
    this.patch(f1.holes, f2.i);
    return { i: f1.i, holes: f2.holes, nullable: f1.nullable && f2.nullable };
  }

  /** An alternative whose preferred branch is `body` (greedy) or the way past it (lazy); returns [pc, its hole]. */
  branch(body, lazy) {
    const pc = this.emit(OP.alt);
    if (lazy) this.arg[pc] = body;
    else this.out[pc] = body;
    return [pc, lazy ? 2 * pc : 2 * pc + 1];
  }

  quest(f1, lazy) {
    const [pc, hole] = this.branch(f1.i, lazy);
    return { i: pc, holes: [hole, ...f1.holes], nullable: true };
  }

  loop(f1, lazy) {
    const [pc, hole] = this.branch(f1.i, lazy);
    this.patch(f1.holes, pc);
    return { i: pc, holes: [hole], nullable: true };
  }

  plus(f1, lazy) {
    return { i: f1.i, holes: this.loop(f1, lazy).holes, nullable: f1.nullable };
  }

  star(f1, lazy) {
    return f1.nullable ? this.quest(this.plus(f1, lazy), lazy) : this.loop(f1, lazy);
  }

  /** `(x(x(...inner...)?)?)?`: `chain` optional copies of the piece, the innermost followed by `inner`. */
  questChain(node) {
    const holes = [];
    let first = 0;
    let open;
    for (let k = 0; k < node.chain; k += 1) {
      const f = this.compile(node.sub[0]);
      const [pc, hole] = this.branch(f.i, node.lazy);
      holes.push(hole);
      if (open === undefined) first = pc;
      else this.patch(open, pc);
      open = f.holes;
    }
    const inner = this.compile(node.inner);
    this.patch(open, inner.i);
    for (const hole of inner.holes) holes.push(hole);
    return { i: first, holes, nullable: true };
  }

  literal(node) {
    return node.runes
      .map((rune) => {
        const orbit = node.fold ? orbitOf(rune) : [rune];
        return this.step(OP.rune, 0, orbit.length === 1 ? (cp) => cp === rune : (cp) => orbit.includes(cp));
      })
      .reduce((f1, f2) => this.cat(f1, f2));
  }

  alternation(node) {
    const pieces = node.sub.map((sub) => this.compile(sub));
    let f = pieces[0];
    for (const piece of pieces.slice(1)) {
      const pc = this.emit(OP.alt);
      this.out[pc] = f.i;
      this.arg[pc] = piece.i;
      for (const hole of piece.holes) f.holes.push(hole);
      f = { i: pc, holes: f.holes, nullable: f.nullable || piece.nullable };
    }
    return f;
  }

  capture(node) {
    const open = this.step(OP.cap, 2 * node.cap);
    const close = this.step(OP.cap, 2 * node.cap + 1);
    return this.cat(this.cat(open, this.compile(node.sub[0])), close);
  }

  compile(node) {
    if (EMPTY[node.op] !== undefined) return this.step(OP.empty, EMPTY[node.op]);
    return KINDS.get(node.op)(this, node);
  }
}

const KINDS = new Map([
  ['empty', (c) => c.step(OP.nop)],
  ['lit', (c, node) => c.literal(node)],
  ['class', (c, node) => c.step(OP.rune, 0, classTest(node.cls))],
  ['any', (c) => c.step(OP.rune, 0, () => true)],
  ['anynl', (c) => c.step(OP.rune, 0, (cp) => cp !== 10)],
  ['cap', (c, node) => c.capture(node)],
  ['star', (c, node) => c.star(c.compile(node.sub[0]), node.lazy)],
  ['plus', (c, node) => c.plus(c.compile(node.sub[0]), node.lazy)],
  ['quest', (c, node) => (node.chain === undefined ? c.quest(c.compile(node.sub[0]), node.lazy) : c.questChain(node))],
  ['concat', (c, node) => node.sub.map((sub) => c.compile(sub)).reduce((f1, f2) => c.cat(f1, f2))],
  ['alt', (c, node) => c.alternation(node)],
]);

/** The program of a parse tree: {op, out, arg, test, start}. */
export function compile(tree) {
  const c = new Compiler();
  const f = c.compile(simplify(tree));
  c.patch(f.holes, c.emit(OP.match));
  return { op: c.op, out: c.out, arg: c.arg, test: c.test, start: f.i };
}
