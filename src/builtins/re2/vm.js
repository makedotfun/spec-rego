// The Pike VM of L073-re2: runs the Thompson program prog.js compiles, yielding Go's
// leftmost-first match and captures in linear time.

import { classMatches, foldOrbit } from './groups.js';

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

// The six facts an assertion can read at a position, as a key: bit 1 at the text's start, bit 2 at
// its end, bit 4 after a newline, bit 8 before one, bit 16 after a word rune, bit 32 before one.
function assertKey(runes, pos) {
  return (pos === 0 ? 1 : 0)
    | (pos === runes.length ? 2 : 0)
    | (pos > 0 && runes[pos - 1] === 0x0a ? 4 : 0)
    | (pos < runes.length && runes[pos] === 0x0a ? 8 : 0)
    | (pos > 0 && isWord(runes[pos - 1]) ? 16 : 0)
    | (pos < runes.length && isWord(runes[pos]) ? 32 : 0);
}

function assertHoldsKey(kind, key) {
  switch (kind) {
    case 'beginText':
      return (key & 1) !== 0;
    case 'endText':
      return (key & 2) !== 0;
    case 'beginLine':
      return (key & 5) !== 0;
    case 'endLine':
      return (key & 10) !== 0;
    case 'wordBoundary':
      return ((key & 16) !== 0) !== ((key & 32) !== 0);
    case 'noWordBoundary':
      return ((key & 16) !== 0) === ((key & 32) !== 0);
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

// Adds the epsilon closure of `pc` at `pos` to `list`: the char/match instructions it reaches
// without consuming, in priority order. `visited` (generation-stamped by `gen`) is shared across
// every addThread of one position, so the whole position's epsilon work stays linear in the
// program: each instruction is explored once, and each save on an explored path makes one
// persistent caps node.
function addThread(prog, list, visited, gen, pc, pos, caps, key, stackPc, stackCaps) {
  stackPc.length = 0;
  stackCaps.length = 0;
  stackPc.push(pc);
  stackCaps.push(caps);
  while (stackPc.length > 0) {
    const p = stackPc.pop();
    const c = stackCaps.pop();
    if (visited[p] === gen) continue;
    visited[p] = gen;
    const inst = prog[p];
    if (inst.op === 'jmp') {
      stackPc.push(inst.x);
      stackCaps.push(c);
    } else if (inst.op === 'split') {
      stackPc.push(inst.y);
      stackCaps.push(c);
      stackPc.push(inst.x);
      stackCaps.push(c);
    } else if (inst.op === 'save') {
      stackPc.push(p + 1);
      stackCaps.push({ slot: inst.slot, pos, prev: c });
    } else if (inst.op === 'assert') {
      if (assertHoldsKey(inst.kind, key)) {
        stackPc.push(p + 1);
        stackCaps.push(c);
      }
    } else {
      list.push({ pc: p, caps: c });
    }
  }
}

function searchFrom(compiled, runes, startPos, anchored = false) {
  const { prog } = compiled;
  const slots = (compiled.numGroups + 1) * 2;
  const visited = new Int32Array(prog.length);
  const stackPc = [];
  const stackCaps = [];
  let gen = 0;
  let clist = [];
  let matched = null;
  for (let pos = startPos; pos <= runes.length; pos++) {
    // Once a match is found, no fresh start can beat it (leftmost wins), so fresh starts stop.
    if (matched === null && (!anchored || pos === startPos)) {
      gen += 1;
      // Existing threads outrank a fresh start: their pcs count as visited for its closure.
      for (const t of clist) visited[t.pc] = gen;
      addThread(prog, clist, visited, gen, 0, pos, null, assertKey(runes, pos), stackPc, stackCaps);
    }
    const nlist = [];
    gen += 1;
    const nkey = pos < runes.length ? assertKey(runes, pos + 1) : 0;
    const matchCache = new Map();
    for (const thread of clist) {
      const inst = prog[thread.pc];
      if (inst.op === 'match') {
        matched = thread.caps;
        break;
      }
      if (pos >= runes.length) continue;
      let m = matchCache.get(inst.cls);
      if (m === undefined) {
        m = classMatches(inst.cls, runes[pos]);
        matchCache.set(inst.cls, m);
      }
      if (m) addThread(prog, nlist, visited, gen, thread.pc + 1, pos + 1, thread.caps, nkey, stackPc, stackCaps);
    }
    if (nlist.length === 0 && matched !== null) return materializeCaps(matched, slots);
    if (nlist.length === 0 && pos === runes.length) return matched === null ? null : materializeCaps(matched, slots);
    clist = nlist;
  }
  return matched === null ? null : materializeCaps(matched, slots);
}

// A long literal prefix makes the Pike VM quadratic (a thread per start position survives), where
// Go's RE2 searches for the prefix first. The program's leading saves and single-rune chars are a
// prefix every match begins with: find its occurrences with KMP over the runes (fold chars match
// their whole orbit), then run the VM anchored at each occurrence in order.
function prefixOf(compiled) {
  if (compiled.prefix !== undefined) return compiled.prefix;
  const { prog } = compiled;
  const prefix = [];
  for (let pc = 0; pc < prog.length; pc++) {
    const inst = prog[pc];
    if (inst.op === 'save') continue;
    if (inst.op !== 'char') break;
    const cls = inst.cls;
    const item = cls.items.length === 1 ? cls.items[0] : null;
    if (cls.negate || item === null || item.neg || item.ranges === undefined
      || item.ranges.length !== 1 || item.ranges[0][0] !== item.ranges[0][1]) break;
    prefix.push({ cp: item.ranges[0][0], fold: cls.fold });
  }
  compiled.prefix = prefix;
  return prefix;
}

function searchWithPrefix(compiled, runes, startPos, prefix) {
  const reps = new Map();
  const repOf = (cp) => {
    let rep = reps.get(cp);
    if (rep === undefined) {
      rep = Math.min(...foldOrbit(cp));
      reps.set(cp, rep);
    }
    return rep;
  };
  const anyFold = prefix.some((p) => p.fold);
  const patSym = prefix.map((p) => (anyFold ? repOf(p.cp) : p.cp));
  const fail = new Array(patSym.length).fill(0);
  for (let i = 1, k = 0; i < patSym.length; i++) {
    while (k > 0 && patSym[i] !== patSym[k]) k = fail[k - 1];
    if (patSym[i] === patSym[k]) k += 1;
    fail[i] = k;
  }
  const exactAt = (pos) => prefix.every((p, i) => (p.fold ? foldOrbit(runes[pos + i]).includes(p.cp) : runes[pos + i] === p.cp));
  for (let pos = startPos, k = 0; pos < runes.length; pos++) {
    const sym = anyFold ? repOf(runes[pos]) : runes[pos];
    while (k > 0 && sym !== patSym[k]) k = fail[k - 1];
    if (sym === patSym[k]) k += 1;
    if (k === patSym.length) {
      const start = pos - patSym.length + 1;
      k = fail[k - 1];
      if (!exactAt(start)) continue;
      const caps = searchFrom(compiled, runes, start, true);
      if (caps !== null) return caps;
    }
  }
  return null;
}

function search(compiled, runes, startPos) {
  const prefix = prefixOf(compiled);
  if (prefix.length >= 8) {
    if (runes.length - startPos < prefix.length) return null;
    return searchWithPrefix(compiled, runes, startPos, prefix);
  }
  return searchFrom(compiled, runes, startPos);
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
  const caps = search(compiled, decoded.runes, startPos);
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
    const caps = search(compiled, decoded.runes, pos);
    if (caps === null) break;
    const m = toMatch(compiled, decoded, caps);
    const empty = caps[0] === caps[1];
    if (!empty || caps[1] !== prevEnd) out.push(m);
    prevEnd = caps[1];
    pos = empty ? caps[1] + 1 : caps[1];
  }
  return out;
}
