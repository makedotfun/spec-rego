// L079-glob: compiling the matcher tree (parse.js) to an NFA and running it, plus glob.quote_meta. The NFA
// accepts exactly the language gobwas/glob's backtracking matcher does (match.go): a literal run matches
// itself, `?` one rune that is not a separator, `*` any run of non-separator runes, `**` any run at all, a
// class one rune in (or, negated, out of) its set or range -- classes are not held back by separators. The
// state-set simulation is linear in the input, so no pattern can make it backtrack exponentially.

import { codePointsOf } from './lexer.js';
import { parseGlob } from './parse.js';

export { GlobSyntaxError } from './parse.js';

const SPECIALS = new Set([0x2a, 0x3f, 0x5c, 0x5b, 0x5d, 0x7b, 0x7d]); // * ? \ [ ] { }

/** `s` with every glob meta character escaped; `,`, `!` and `-` are not meta characters here (syntax.IsSpecial). */
export function quoteMeta(s) {
  let out = '';
  for (const { cp, ch } of codePointsOf(s)) out += SPECIALS.has(cp) ? `\\${ch}` : ch;
  return out;
}

class Nfa {
  constructor() {
    this.eps = [];
    this.trans = [];
  }

  state() {
    this.eps.push([]);
    this.trans.push([]);
    return this.eps.length - 1;
  }

  link(from, to) {
    this.eps[from].push(to);
  }

  move(from, pred, to) {
    this.trans[from].push({ pred, to });
  }
}

const lit = (cp) => (x) => x === cp;

function buildStar(nfa, pred) {
  const start = nfa.state();
  const end = nfa.state();
  nfa.link(start, end);
  nfa.move(start, pred, start);
  return { start, end };
}

function buildText(nfa, s) {
  const start = nfa.state();
  let cur = start;
  for (const { cp } of codePointsOf(s)) {
    const next = nfa.state();
    nfa.move(cur, lit(cp), next);
    cur = next;
  }
  return { start, end: cur };
}

function buildOne(nfa, pred) {
  const start = nfa.state();
  const end = nfa.state();
  nfa.move(start, pred, end);
  return { start, end };
}

function buildSeq(nfa, items, sep) {
  const start = nfa.state();
  let cur = start;
  for (const item of items) {
    const f = build(nfa, item, sep);
    nfa.link(cur, f.start);
    cur = f.end;
  }
  return { start, end: cur };
}

function buildAlt(nfa, items, sep) {
  const start = nfa.state();
  const end = nfa.state();
  for (const item of items) {
    const f = build(nfa, item, sep);
    nfa.link(start, f.start);
    nfa.link(f.end, end);
  }
  return { start, end };
}

function build(nfa, node, sep) {
  const notSep = (x) => !sep.has(x);
  switch (node.t) {
    case 'void': {
      const start = nfa.state();
      const end = nfa.state();
      nfa.link(start, end);
      return { start, end };
    }
    case 'text': return buildText(nfa, node.s);
    case 'single': return buildOne(nfa, notSep);
    case 'any': return buildStar(nfa, notSep);
    case 'super': return buildStar(nfa, () => true);
    case 'set': return buildOne(nfa, (x) => node.cps.has(x) !== node.not);
    case 'range': return buildOne(nfa, (x) => (x >= node.lo && x <= node.hi) !== node.not);
    case 'seq': return buildSeq(nfa, node.items, sep);
    case 'alt': return buildAlt(nfa, node.items, sep);
    default: return buildOne(nfa, () => false);
  }
}

function closure(nfa, states) {
  const seen = new Set(states);
  const work = [...states];
  while (work.length > 0) {
    const s = work.pop();
    for (const to of nfa.eps[s]) {
      if (!seen.has(to)) {
        seen.add(to);
        work.push(to);
      }
    }
  }
  return seen;
}

function run(nfa, frag, text) {
  let cur = closure(nfa, [frag.start]);
  for (const { cp } of codePointsOf(text)) {
    const next = [];
    for (const s of cur) {
      for (const { pred, to } of nfa.trans[s]) if (pred(cp)) next.push(to);
    }
    if (next.length === 0) return false;
    cur = closure(nfa, next);
  }
  return cur.has(frag.end);
}

/**
 * The matcher for `pattern` with `separators` (an array of code points): a function of the string to match.
 * Throws GlobSyntaxError for a malformed pattern.
 */
export function compileGlob(pattern, separators) {
  const tree = parseGlob(pattern);
  const nfa = new Nfa();
  const frag = build(nfa, tree, new Set(separators));
  return (text) => run(nfa, frag, text);
}
