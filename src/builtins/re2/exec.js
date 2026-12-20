// L073-re2: leftmost-first matching by Pike VM simulation (DESIGN.md "Leaves").
//
// Every thread of the NFA runs in parallel, in priority order, one code point at a time: the
// first match a backtracking search would find is the one kept, with its captures, and no pattern
// takes exponential time ((a+)+$ against a long run of a's is linear here). A new start thread is
// injected at each position below every thread already running, which is what makes the match
// leftmost; once a match stands, no later start is injected and every thread below the matching
// one is cut, while the threads above it run on for a better match. Threads reaching an
// instruction already reached at this position are dropped: the one that arrived first is the
// higher-priority one. Positions are code-point indices into the text; assertions see the whole
// text, so ^ and \A do not move when a search starts part-way through it.

import { ASSERT, OP } from './compile.js';

const isWord = (cp) => cp >= 0
  && ((cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || cp === 0x5f || (cp >= 0x61 && cp <= 0x7a));

function assertHolds(kind, pos, cps) {
  const prev = pos > 0 ? cps[pos - 1] : -1;
  const next = pos < cps.length ? cps[pos] : -1;
  switch (kind) {
    case ASSERT.bot: return pos === 0;
    case ASSERT.eot: return pos === cps.length;
    case ASSERT.bol: return pos === 0 || prev === 0xa;
    case ASSERT.eol: return pos === cps.length || next === 0xa;
    case ASSERT.wb: return isWord(prev) !== isWord(next);
    default: return isWord(prev) === isWord(next);
  }
}

/** The code points of `text` and the UTF-16 offset of each, with the end offset last. */
export function codePointsOf(text) {
  const cps = [];
  const offsets = [0];
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i);
    cps.push(cp);
    i += cp > 0xffff ? 2 : 1;
    offsets.push(i);
  }
  return { cps, offsets };
}

class Machine {
  constructor(prog, cps, groupCount) {
    this.prog = prog;
    this.cps = cps;
    this.capsSize = 2 * (groupCount + 1);
    this.visited = new Int32Array(prog.size);
    this.generation = 0;
  }

  newList() {
    this.generation += 1;
    return { threads: [], gen: this.generation };
  }

  addThread(list, pc, pos, caps) {
    const { op, out, out2, arg } = this.prog;
    const stack = [[pc, caps]];
    while (stack.length > 0) {
      const [at, threadCaps] = stack.pop();
      if (this.visited[at] === list.gen) continue;
      this.visited[at] = list.gen;
      if (op[at] === OP.char || op[at] === OP.match) {
        list.threads.push({ pc: at, caps: threadCaps });
      } else if (op[at] === OP.split) {
        stack.push([out2[at], threadCaps], [out[at], threadCaps]);
      } else if (op[at] === OP.save) {
        const nextCaps = threadCaps.slice();
        nextCaps[arg[at]] = pos;
        stack.push([out[at], nextCaps]);
      } else if (op[at] === OP.assert) {
        if (assertHolds(arg[at], pos, this.cps)) stack.push([out[at], threadCaps]);
      } else {
        stack.push([out[at], threadCaps]);
      }
    }
  }

  startCaps(pos) {
    const caps = new Array(this.capsSize).fill(-1);
    caps[0] = pos;
    return caps;
  }

  /** The capture slots of the leftmost-first match at or after code-point `from`, or null. */
  search(from) {
    const { op, out, test } = this.prog;
    let clist = this.newList();
    let matched = null;
    for (let pos = from; pos <= this.cps.length; pos += 1) {
      if (matched === null) this.addThread(clist, this.prog.start, pos, this.startCaps(pos));
      const nlist = this.newList();
      for (const thread of clist.threads) {
        if (op[thread.pc] === OP.match) {
          matched = thread.caps.slice();
          matched[1] = pos;
          break;
        }
        if (pos < this.cps.length && test[thread.pc](this.cps[pos])) {
          this.addThread(nlist, out[thread.pc], pos + 1, thread.caps);
        }
      }
      clist = nlist;
      if (matched !== null && clist.threads.length === 0) break;
    }
    return matched;
  }
}

/** The capture slots (code-point positions, -1 unset) of the match, or null when there is none. */
export function searchProgram(prog, groupCount, cps, fromCp) {
  return new Machine(prog, cps, groupCount).search(fromCp);
}
