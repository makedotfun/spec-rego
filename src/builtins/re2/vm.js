// The Pike VM of L073-re2: runs the Thompson program prog.js compiles, yielding Go's
// leftmost-first match and captures in linear time.

import { classMatches } from './groups.js';

function decodeRunes(text) {
  const runes = [];
  const indexes = [];
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i);
    indexes.push(i);
    runes.push(cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp);
    i += cp > 0xffff ? 2 : 1;
  }
  indexes.push(text.length);
  return { runes, indexes };
}

const isWord = (cp) => (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || cp === 0x5f || (cp >= 0x61 && cp <= 0x7a);

function assertHolds(kind, runes, pos) {
  switch (kind) {
    case 'beginText':
      return pos === 0;
    case 'endText':
      return pos === runes.length;
    case 'beginLine':
      return pos === 0 || runes[pos - 1] === 0x0a;
    case 'endLine':
      return pos === runes.length || runes[pos] === 0x0a;
    case 'wordBoundary':
      return isWord(pos > 0 ? runes[pos - 1] : -1) !== isWord(pos < runes.length ? runes[pos] : -1);
    case 'noWordBoundary':
      return isWord(pos > 0 ? runes[pos - 1] : -1) === isWord(pos < runes.length ? runes[pos] : -1);
    default:
      return false;
  }
}

// A thread's captures are a persistent list of {slot, pos, prev} saves, newest first: a save is
// one small node instead of a copy of every slot, so a pattern with thousands of groups stays
// linear. materializeCaps reads the list back into a slot array (the newest save of a slot wins).
function materializeCaps(caps, slots) {
  const out = new Array(slots).fill(-1);
  for (let c = caps; c !== null; c = c.prev) {
    if (out[c.slot] === -1) out[c.slot] = c.pos;
  }
  return out;
}

function addThread(prog, list, visited, pc, pos, caps, runes) {
  const stack = [[pc, caps]];
  while (stack.length > 0) {
    const [p, c] = stack.pop();
    if (visited.has(p)) continue;
    visited.add(p);
    const inst = prog[p];
    if (inst.op === 'jmp') {
      stack.push([inst.x, c]);
    } else if (inst.op === 'split') {
      stack.push([inst.y, c]);
      stack.push([inst.x, c]);
    } else if (inst.op === 'save') {
      stack.push([p + 1, { slot: inst.slot, pos, prev: c }]);
    } else if (inst.op === 'assert') {
      if (assertHolds(inst.kind, runes, pos)) stack.push([p + 1, c]);
    } else {
      list.push({ pc: p, caps: c });
    }
  }
}

function slotsOf(caps) {
  const slots = [];
  for (let c = caps; c !== null; c = c.prev) slots.push(c.slot);
  return slots;
}

function capsOf(slots, pos) {
  let caps = null;
  for (let i = slots.length - 1; i >= 0; i--) caps = { slot: slots[i], pos, prev: caps };
  return caps;
}

function searchFrom(compiled, runes, startPos) {
  const { prog } = compiled;
  const slots = (compiled.numGroups + 1) * 2;
  let clist = [];
  let clistPcs = new Set();
  let matched = null;
  // The epsilon closure of the start instruction depends on the position only through the six
  // assertion facts below, so it is computed once per fact combination and re-stamped with the
  // position's saves. Once a match is found, no fresh start can beat it (leftmost wins), so
  // fresh starts stop.
  const closures = new Map();
  const freshAt = (pos) => {
    const key = (pos === 0 ? 1 : 0)
      | (pos === runes.length ? 2 : 0)
      | (pos > 0 && runes[pos - 1] === 0x0a ? 4 : 0)
      | (pos < runes.length && runes[pos] === 0x0a ? 8 : 0)
      | (pos > 0 && isWord(runes[pos - 1]) ? 16 : 0)
      | (pos < runes.length && isWord(runes[pos]) ? 32 : 0);
    let tpl = closures.get(key);
    if (tpl === undefined) {
      const list = [];
      addThread(prog, list, new Set(), 0, pos, null, runes);
      tpl = list.map((t) => ({ pc: t.pc, slots: slotsOf(t.caps) }));
      closures.set(key, tpl);
    }
    return tpl.map((t) => ({ pc: t.pc, caps: capsOf(t.slots, pos) }));
  };
  for (let pos = startPos; pos <= runes.length; pos++) {
    if (matched === null) {
      for (const t of freshAt(pos)) {
        if (!clistPcs.has(t.pc)) {
          clistPcs.add(t.pc);
          clist.push(t);
        }
      }
    }
    const nlist = [];
    const nvisited = new Set();
    for (const thread of clist) {
      const inst = prog[thread.pc];
      if (inst.op === 'match') {
        matched = thread.caps;
        break;
      }
      if (pos < runes.length && classMatches(inst.cls, runes[pos])) {
        addThread(prog, nlist, nvisited, thread.pc + 1, pos + 1, thread.caps, runes);
      }
    }
    if (nlist.length === 0 && matched !== null) return materializeCaps(matched, slots);
    if (nlist.length === 0 && pos === runes.length) return matched === null ? null : materializeCaps(matched, slots);
    clist = nlist;
    clistPcs = nvisited;
  }
  return matched === null ? null : materializeCaps(matched, slots);
}

function toMatch(compiled, decoded, caps) {
  const groups = [];
  for (let i = 0; i <= compiled.numGroups; i++) {
    const s = caps[i * 2];
    const e = caps[i * 2 + 1];
    groups.push(s < 0 ? [-1, -1] : [decoded.indexes[s], decoded.indexes[e]]);
  }
  return { start: groups[0][0], end: groups[0][1], groups, caps };
}

/**
 * exec(text, from): the leftmost-first match of the program in `text` at or after JS string index
 * `from` (assertions still see the whole text), as {start, end, groups} of JS string indices with
 * [-1, -1] for a group that did not participate, or null.
 */
export function execCompiled(compiled, text, from = 0) {
  const decoded = decodeRunes(text);
  let startPos = decoded.indexes.findIndex((idx) => idx >= from);
  if (startPos < 0) startPos = decoded.runes.length;
  const caps = searchFrom(compiled, decoded.runes, startPos);
  return caps === null ? null : toMatch(compiled, decoded, caps);
}

/**
 * Go's allMatches walk: successive non-overlapping matches of the program in `text`, an empty match
 * adjacent to the previous match's end refused, at most `n` of them (every one when n < 0).
 */
export function allMatches(compiled, text, n) {
  const decoded = decodeRunes(text);
  const out = [];
  let pos = 0;
  let prevEnd = -1;
  while ((n < 0 || out.length < n) && pos <= decoded.runes.length) {
    const caps = searchFrom(compiled, decoded.runes, pos);
    if (caps === null) break;
    const m = toMatch(compiled, decoded, caps);
    const empty = caps[0] === caps[1];
    if (!empty || caps[1] !== prevEnd) out.push(m);
    prevEnd = caps[1];
    pos = empty ? caps[1] + 1 : caps[1];
  }
  return out;
}
