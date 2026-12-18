// L073. An ordered Pike VM. The first thread to reach an instruction owns it for this position.
// After an accept, only higher-priority paths already queued for the next rune can improve it.
// No recursion or backtracking, including in the epsilon closure of long optional sequences.

import { word } from './classes.js';

function assertion(kind, text, pos) {
  if (kind === 'A') return pos === 0;
  if (kind === 'z') return pos === text.length;
  if (kind === '^') return !pos || text[pos - 1] === '\n';
  if (kind === '$') return pos === text.length || text[pos] === '\n';
  const boundary = word(text[pos - 1]) !== word(text[pos]);
  return boundary === (kind === 'b');
}

function step(state, pc, captures, pos) {
  const { code, seen, stack, next, text, slots } = state;
  stack.push(pc, captures);
  while (stack.length) {
    let cap = stack.pop();
    let id = stack.pop();
    while (seen[id] !== state.generation) {
      seen[id] = state.generation;
      const inst = code[id];
      if (inst.op === 'accept') {
        stack.length = 0;
        return slots ? cap : true;
      }
      if (inst.op === 'consume') {
        if (pos < text.length && inst.test(text[pos])) next.push(inst.next, cap);
        break;
      }
      if (inst.op === 'split') stack.push(inst.other, cap);
      if (inst.op === 'assert' && !assertion(inst.kind, text, pos)) break;
      if (inst.op === 'save' && inst.slot < slots) {
        cap = cap.slice();
        cap[inst.slot] = pos;
      }
      id = inst.next;
    }
  }
}

function machine({ code, start }, text, slots) {
  return { code, start, text, slots, generation: 0, seen: new Uint32Array(code.length), stack: [], next: [] };
}

function search(state, from) {
  const { text, slots, start } = state;
  let queue = [];
  let best = null;
  state.next.length = 0;
  for (let pos = from; pos <= text.length; pos++) {
    if (!best) queue.push(start, slots ? [pos, -1] : null);
    state.generation++;
    for (let i = 0; i < queue.length; i += 2) {
      const hit = step(state, queue[i], queue[i + 1], pos);
      if (hit) {
        if (!slots) return true;
        best = hit;
        best[1] = pos;
        break;
      }
    }
    if (best && !state.next.length) break;
    queue.length = 0;
    [queue, state.next] = [state.next, queue];
  }
  if (best) {
    for (let i = 2; i < slots; i++) best[i] ??= -1;
  }
  return best;
}

const runes = text => typeof text === 'string' ? [...text.toWellFormed()] : text;

export function executable(program, names) {
  const slots = names.length * 2;
  return Object.freeze({
    names,
    match(text) {
      return !!search(machine(program, runes(text), 0), 0);
    },
    exec(text, from = 0) {
      return search(machine(program, runes(text), slots), from);
    },
    // As in Go regexp.matches, ignore an empty match touching the previous match's end.
    *all(text, limit = -1, submatches = true) {
      const state = machine(program, runes(text), submatches ? slots : 2);
      let previous = -1;
      let pos = 0;
      while (pos <= state.text.length && limit !== 0) {
        const hit = search(state, pos);
        if (!hit) return;
        const [a, b] = hit;
        if (a !== b || a !== previous) {
          yield hit;
          if (limit > 0) limit--;
        }
        previous = b;
        pos = a === b ? b + 1 : b;
      }
    },
  });
}
