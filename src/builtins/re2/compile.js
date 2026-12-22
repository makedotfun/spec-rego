// Go's regexp/syntax Simplify and Compile: the parse tree to a program for the machine (machine.js).
// Instructions: {op: 'fail'} at 0, {op: 'rune', test, out}, {op: 'alt', out, arg} (out first), {op: 'save', arg, out},
// {op: 'empty', arg: condition, out}, {op: 'nop', out}, {op: 'match'}. A fragment is {i, out, nullable}: its first
// instruction, the holes [pc, field] still to be patched, and whether it can match the empty string.

import { foldEqual } from './fold.js';
import { EMPTY } from './machine.js';

// repeat1: Go's simplify1 for star, plus and quest: of the empty match it is the empty match, of itself itself.
function repeat1(op, greedy, sub) {
  if (sub.op === 'empty' || (sub.op === op && sub.greedy === greedy)) return sub;
  return { op, greedy, sub };
}

// simplifyRepeat: x{n,m} as concatenations of x and nested optional x, as Go's Simplify rewrites it.
function simplifyRepeat(re) {
  const sub = simplify(re.sub);
  const { min, max, greedy } = re;
  if (min === 0 && max === 0) return { op: 'empty' };
  if (max === -1) {
    if (min === 0) return repeat1('star', greedy, sub);
    if (min === 1) return repeat1('plus', greedy, sub);
    return { op: 'concat', subs: [...Array(min - 1).fill(sub), repeat1('plus', greedy, sub)] };
  }
  if (min === 1 && max === 1) return sub;
  const prefix = Array(min).fill(sub);
  if (max > min) {
    let suffix = repeat1('quest', greedy, sub);
    for (let k = min + 1; k < max; k += 1) suffix = repeat1('quest', greedy, { op: 'concat', subs: [sub, suffix] });
    return prefix.length === 0 ? suffix : { op: 'concat', subs: [...prefix, suffix] };
  }
  return prefix.length > 0 ? { op: 'concat', subs: prefix } : { op: 'nomatch' };
}

/** The tree with every counted repeat expanded and idempotent repeats collapsed. */
export function simplify(re) {
  switch (re.op) {
    case 'cap': return { ...re, sub: simplify(re.sub) };
    case 'concat': case 'alt': return { op: re.op, subs: re.subs.map(simplify) };
    case 'star': case 'plus': case 'quest': return repeat1(re.op, re.greedy, simplify(re.sub));
    case 'repeat': return simplifyRepeat(re);
    default: return re;
  }
}

class Compiler {
  constructor() {
    this.insts = [{ op: 'fail' }];
  }

  inst(op, extra = {}) {
    this.insts.push({ op, out: 0, arg: 0, ...extra });
    return this.insts.length - 1;
  }

  patch(holes, target) {
    for (const [pc, field] of holes) this.insts[pc][field] = target;
  }

  // single: a one-instruction fragment with its out hole.
  single(op, extra, nullable) {
    const i = this.inst(op, extra);
    return { i, out: [[i, 'out']], nullable };
  }

  fail() {
    return { i: 0, out: [], nullable: false };
  }

  cat(f1, f2) {
    if (f1.i === 0 || f2.i === 0) return this.fail();
    this.patch(f1.out, f2.i);
    return { i: f1.i, out: f2.out, nullable: f1.nullable && f2.nullable };
  }

  alt(f1, f2) {
    if (f1.i === 0) return f2;
    if (f2.i === 0) return f1;
    const i = this.inst('alt', { out: f1.i, arg: f2.i });
    return { i, out: [...f1.out, ...f2.out], nullable: f1.nullable || f2.nullable };
  }

  // branch: an alt into f1 (preferred when greedy) whose other way is left as a hole.
  branch(f1, greedy) {
    const i = this.inst('alt', greedy ? { out: f1.i } : { arg: f1.i });
    return { i, hole: [i, greedy ? 'arg' : 'out'] };
  }

  quest(f1, greedy) {
    const { i, hole } = this.branch(f1, greedy);
    return { i, out: [hole, ...f1.out], nullable: true };
  }

  loop(f1, greedy) {
    const { i, hole } = this.branch(f1, greedy);
    this.patch(f1.out, i);
    return { i, out: [hole], nullable: f1.nullable };
  }

  // star: Go's (x+)? for a nullable x, so an empty iteration keeps the priority order right.
  star(f1, greedy) {
    return f1.nullable ? this.quest(this.plus(f1, greedy), greedy) : this.loop(f1, greedy);
  }

  plus(f1, greedy) {
    return { i: f1.i, out: this.loop(f1, greedy).out, nullable: f1.nullable };
  }

  compile(re) {
    switch (re.op) {
      case 'nomatch': return this.fail();
      case 'empty': return this.single('nop', {}, true);
      case 'lit': return this.single('rune', { test: re.fold ? (cp) => foldEqual(cp, re.r) : (cp) => cp === re.r }, false);
      case 'class': return this.single('rune', { test: re.test }, false);
      case 'anynl': return this.single('rune', { test: (cp) => cp !== 0x0a }, false);
      case 'any': return this.single('rune', { test: () => true }, false);
      case 'cap': return this.cat(this.cat(this.save(re.cap * 2), this.compile(re.sub)), this.save(re.cap * 2 + 1));
      case 'star': return this.star(this.compile(re.sub), re.greedy);
      case 'plus': return this.plus(this.compile(re.sub), re.greedy);
      case 'quest': return this.quest(this.compile(re.sub), re.greedy);
      case 'concat': return this.concat(re.subs);
      case 'alt': return re.subs.reduce((f, sub) => this.alt(f, this.compile(sub)), this.fail());
      default: return this.single('empty', { arg: EMPTY[re.op] }, true);
    }
  }

  save(slot) {
    return this.single('save', { arg: slot }, true);
  }

  concat(subs) {
    let f = this.compile(subs[0]);
    for (const sub of subs.slice(1)) f = this.cat(f, this.compile(sub));
    return f;
  }
}

/** The program of the simplified tree `re`: {insts, start, numCap}. */
export function compileProgram(re, numCap) {
  const c = new Compiler();
  const f = c.compile(re);
  c.patch(f.out, c.inst('match'));
  return { insts: c.insts, start: f.i, numCap };
}
