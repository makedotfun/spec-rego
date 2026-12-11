// The Pike VM: leftmost-first matching over a Thompson NFA. A thread's priority is its path of split
// choices (0 first arm, 1 second arm), compared lexicographically with a shorter prefix first; the list
// order is that priority order, so the first thread to reach a pc at a position is the one that counts.
// A recorded match is kept, and a live thread of higher priority may still beat it, so the run stops
// once no live thread outranks the recorded match. A visited set per position stops epsilon loops and
// nested-quantifier blowup.

import { isWord } from './runes.js';

/** Whether the assertion `kind` holds at code-point position `pos` of `cps`. */
function assertHolds(kind, cps, pos) {
  switch (kind) {
    case 'bot':
      return pos === 0;
    case 'eot':
      return pos === cps.length;
    case 'bol':
      return pos === 0 || cps[pos - 1] === 10;
    case 'eol':
      return pos === cps.length || cps[pos] === 10;
    case 'wb':
      return isWord(pos > 0 ? cps[pos - 1] : -1) !== isWord(pos < cps.length ? cps[pos] : -1);
    case 'nwb':
      return isWord(pos > 0 ? cps[pos - 1] : -1) === isWord(pos < cps.length ? cps[pos] : -1);
    default:
      return false;
  }
}

/** True when split-path `a` outranks `b` (lexicographic, a shorter prefix first). */
function pathLess(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return a.length < b.length;
}

/** True when thread `a` outranks `b`: an earlier start wins, then the split path. */
function outranks(a, b) {
  if (a.start !== b.start) return a.start < b.start;
  return pathLess(a.path, b.path);
}

/** `text` as code points with their UTF-16 offsets, and the code-point index of UTF-16 index `from`. */
function splitCodePoints(text, from) {
  const cps = [];
  const offs = [];
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i);
    const w = cp > 0xffff ? 2 : 1;
    cps.push(cp);
    offs.push(i);
    i += w;
  }
  offs.push(text.length);
  let fromCp = 0;
  while (fromCp < cps.length && offs[fromCp] < from) fromCp++;
  return { cps, offs, fromCp };
}

/**
 * The leftmost-first match of `prog` in `text` from UTF-16 index `from`: {start, end, groups} in UTF-16
 * offsets (groups[0] the whole match, an unmatched group null), or null. `groups` is the capture count.
 */
export function execProgram(prog, groups, text, from) {
  const { cps, offs, fromCp } = splitCodePoints(text, from);
  const n = cps.length;
  const slots = 2 * (groups + 1);
  const blank = () => new Array(slots).fill(-1);

  /** Add the thread at `pc` (following epsilon instructions) to `list`, in priority order. */
  const addThread = (list, seen, pc, pos, saved, start, path) => {
    if (seen.has(pc)) return;
    seen.add(pc);
    const ins = prog[pc];
    if (ins.op === 'jmp') {
      addThread(list, seen, ins.x, pos, saved, start, path);
    } else if (ins.op === 'split') {
      addThread(list, seen, ins.x, pos, saved, start, [...path, 0]);
      addThread(list, seen, ins.y, pos, saved, start, [...path, 1]);
    } else if (ins.op === 'save') {
      const next = saved.slice();
      next[ins.slot] = pos;
      addThread(list, seen, pc + 1, pos, next, start, path);
    } else if (ins.op === 'assert') {
      if (assertHolds(ins.kind, cps, pos)) addThread(list, seen, pc + 1, pos, saved, start, path);
    } else {
      list.push({ pc, saved, start, path });
    }
  };

  let match = null;
  let clist = [];
  addThread(clist, new Set(), 0, fromCp, blank(), fromCp, []);
  for (let pos = fromCp; pos <= n; pos++) {
    const nlist = [];
    const nseen = new Set();
    for (const t of clist) {
      const ins = prog[t.pc];
      if (ins.op === 'match') {
        if (match === null || outranks(t, match)) match = { saved: t.saved, start: t.start, path: t.path };
      } else if (ins.op === 'char' && pos < n && ins.test(cps[pos])) {
        addThread(nlist, nseen, t.pc + 1, pos + 1, t.saved, t.start, t.path);
      }
    }
    if (match !== null && !nlist.some((t) => outranks(t, match))) break;
    if (pos === n) break;
    if (match === null) addThread(nlist, nseen, 0, pos + 1, blank(), pos + 1, []);
    clist = nlist;
  }
  if (match === null) return null;
  const saved = match.saved;
  const out = [];
  for (let g = 0; g <= groups; g++) {
    const s = saved[2 * g];
    const e = saved[2 * g + 1];
    out.push(s < 0 || e < 0 ? null : [offs[s], offs[e]]);
  }
  return { start: offs[saved[0]], end: offs[saved[1]], groups: out };
}
