// L073-re2: the AST compiled to a Thompson NFA program (DESIGN.md "Leaves").
//
// Instructions are parallel arrays: op, out, out2, arg and test. A split tries out before out2,
// which is where leftmost-first priority lives: alternation branches in order, a greedy repetition
// entering its body before leaving it, a lazy one the other way round. Counted repetitions are
// expanded: min copies, then a star for an unbounded tail or nested optionals for a bounded one,
// so (a{2,4}) captures from its last copy as Go's does. Expansion past the instruction cap is
// Go's "expression too large" rather than a program no case could run.

import { ERR, syntaxError } from './errors.js';

export const OP = Object.freeze({ char: 0, split: 1, jmp: 2, save: 3, assert: 4, match: 5 });
export const ASSERT = Object.freeze({ bot: 0, eot: 1, bol: 2, eol: 3, wb: 4, nwb: 5 });
const MAX_INSTRUCTIONS = 2_000_000;

class Builder {
  constructor(pattern) {
    this.pattern = pattern;
    this.op = [];
    this.out = [];
    this.out2 = [];
    this.arg = [];
    this.test = [];
  }

  emit(op, out, out2 = -1, arg = 0, test = null) {
    if (this.op.length >= MAX_INSTRUCTIONS) throw syntaxError(ERR.tooLarge, this.pattern);
    this.op.push(op);
    this.out.push(out);
    this.out2.push(out2);
    this.arg.push(arg);
    this.test.push(test);
    return this.op.length - 1;
  }

  split(first, second) {
    return this.emit(OP.split, first, second);
  }

  star(sub, greedy, next) {
    const split = this.emit(OP.split, -1, -1);
    const body = this.compile(sub, split);
    this.out[split] = greedy ? body : next;
    this.out2[split] = greedy ? next : body;
    return split;
  }

  optionals(sub, count, greedy, next) {
    let cur = next;
    for (let i = 0; i < count; i += 1) {
      const split = this.emit(OP.split, -1, -1);
      const body = this.compile(sub, cur);
      this.out[split] = greedy ? body : cur;
      this.out2[split] = greedy ? cur : body;
      cur = split;
    }
    return cur;
  }

  repeat(node, next) {
    let cur = node.max < 0
      ? this.star(node.sub, node.greedy, next)
      : this.optionals(node.sub, node.max - node.min, node.greedy, next);
    for (let i = 0; i < node.min; i += 1) cur = this.compile(node.sub, cur);
    return cur;
  }

  alt(parts, next) {
    let cur = this.compile(parts[parts.length - 1], next);
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      cur = this.split(this.compile(parts[i], next), cur);
    }
    return cur;
  }

  compile(node, next) {
    switch (node.kind) {
      case 'empty': return next;
      case 'char': return this.emit(OP.char, next, -1, 0, node.test);
      case 'assert': return this.emit(OP.assert, next, -1, ASSERT[node.assert]);
      case 'capture': {
        const end = this.emit(OP.save, next, -1, 2 * node.index + 1);
        return this.emit(OP.save, this.compile(node.sub, end), -1, 2 * node.index);
      }
      case 'concat': {
        let cur = next;
        for (let i = node.parts.length - 1; i >= 0; i -= 1) cur = this.compile(node.parts[i], cur);
        return cur;
      }
      case 'alt': return this.alt(node.parts, next);
      case 'repeat': return this.repeat(node, next);
      default: return next;
    }
  }
}

/** The NFA program of a parsed pattern: {op, out, out2, arg, test, start, size}. */
export function compileProgram(ast, pattern) {
  const builder = new Builder(pattern);
  const match = builder.emit(OP.match, -1);
  const start = builder.compile(ast, match);
  return {
    op: Int8Array.from(builder.op),
    out: Int32Array.from(builder.out),
    out2: Int32Array.from(builder.out2),
    arg: Int32Array.from(builder.arg),
    test: builder.test,
    start,
    size: builder.op.length,
  };
}
