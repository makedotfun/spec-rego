// Go's regexp NFA (exec.go): a Pike machine over the program of compile.js, in leftmost-first mode. Threads are
// ordered by priority; the first to reach the match cuts those behind it, and once anything has matched no new
// thread starts, so the match found is the one Go finds. Positions are UTF-16 indices into the text, stepped by
// code point, and the captures are such positions (-1 unset).

const BEGIN_LINE = 1;
const END_LINE = 2;
const BEGIN_TEXT = 4;
const END_TEXT = 8;
const WORD_BOUNDARY = 16;
const NO_WORD_BOUNDARY = 32;

/** The empty-width condition of each assertion node. */
export const EMPTY = Object.freeze({
  bol: BEGIN_LINE, eol: END_LINE, bot: BEGIN_TEXT, eot: END_TEXT, wordb: WORD_BOUNDARY, nwordb: NO_WORD_BOUNDARY,
});

const isWordChar = (cp) => (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) || (cp >= 0x30 && cp <= 0x39) || cp === 0x5f;

// conditions: Go's EmptyOpContext: the assertions that hold between the code points r1 and r2 (-1 at either end).
function conditions(r1, r2) {
  let op = NO_WORD_BOUNDARY;
  let boundary = 0;
  if (isWordChar(r1)) boundary = 1;
  else if (r1 === 0x0a) op |= BEGIN_LINE;
  else if (r1 < 0) op |= BEGIN_TEXT | BEGIN_LINE;
  if (isWordChar(r2)) boundary ^= 1;
  else if (r2 === 0x0a) op |= END_LINE;
  else if (r2 < 0) op |= END_TEXT | END_LINE;
  if (boundary !== 0) op ^= WORD_BOUNDARY | NO_WORD_BOUNDARY;
  return op;
}

const runeAt = (text, pos) => (pos >= text.length ? -1 : text.codePointAt(pos));
const widthOf = (cp) => (cp > 0xffff ? 2 : 1);

// runeBefore: the code point ending at `pos`, -1 at the start.
function runeBefore(text, pos) {
  if (pos === 0) return -1;
  const low = text.charCodeAt(pos - 1);
  if (low >= 0xdc00 && low <= 0xdfff && pos >= 2) {
    const high = text.charCodeAt(pos - 2);
    if (high >= 0xd800 && high <= 0xdbff) return text.codePointAt(pos - 2);
  }
  return low;
}

// A queue of threads in priority order, with a sparse set so each instruction is entered once per step.
class Queue {
  constructor(size) {
    this.sparse = new Uint32Array(size);
    this.dense = [];
  }

  has(pc) {
    const j = this.sparse[pc];
    return j < this.dense.length && this.dense[j].pc === pc;
  }

  // add: Go's machine.add: follows the empty-width instructions from `pc`, parking a thread at each rune or match.
  add(insts, pc0, pos, cap, cond) {
    let pc = pc0;
    for (;;) {
      if (pc === 0 || this.has(pc)) return;
      this.sparse[pc] = this.dense.length;
      const entry = { pc, t: null };
      this.dense.push(entry);
      const inst = insts[pc];
      if (inst.op === 'alt') {
        this.add(insts, inst.out, pos, cap, cond);
        pc = inst.arg;
      } else if (inst.op === 'nop') {
        pc = inst.out;
      } else if (inst.op === 'empty') {
        if ((cond & inst.arg) !== inst.arg) return;
        pc = inst.out;
      } else if (inst.op === 'save') {
        const old = cap[inst.arg];
        cap[inst.arg] = pos;
        this.add(insts, inst.out, pos, cap, cond);
        cap[inst.arg] = old;
        return;
      } else {
        entry.t = cap.slice();
        return;
      }
    }
  }
}

/**
 * Runs `prog` over `text` from `pos` (with the text before it as context): the captures of the leftmost-first match,
 * 2 * (numCap + 1) positions, or null when nothing matches.
 */
export function execute(prog, text, pos) {
  const { insts } = prog;
  const ncap = 2 * (prog.numCap + 1);
  let runq = new Queue(insts.length);
  let nextq = new Queue(insts.length);
  let matched = null;
  let p = pos;
  let r = runeAt(text, p);
  let width = r < 0 ? 0 : widthOf(r);
  let r1 = r < 0 ? -1 : runeAt(text, p + width);
  let cond = conditions(runeBefore(text, pos), r);
  for (;;) {
    if (runq.dense.length === 0 && matched !== null) break;
    if (matched === null) {
      const cap = new Array(ncap).fill(-1);
      cap[0] = p;
      runq.add(insts, prog.start, p, cap, cond);
    }
    cond = conditions(r, r1);
    for (let j = 0; j < runq.dense.length; j += 1) {
      const { pc, t } = runq.dense[j];
      if (t === null) continue;
      const inst = insts[pc];
      if (inst.op === 'match') {
        t[1] = p;
        matched = t;
        break;
      }
      if (r >= 0 && inst.test(r)) nextq.add(insts, inst.out, p + width, t, cond);
    }
    runq.dense.length = 0;
    if (width === 0) break;
    p += width;
    r = r1;
    width = r < 0 ? 0 : widthOf(r);
    r1 = r < 0 ? -1 : runeAt(text, p + width);
    [runq, nextq] = [nextq, runq];
  }
  return matched;
}
