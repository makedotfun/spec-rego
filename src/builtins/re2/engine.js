// The RE2 program of a parsed pattern and its Pike VM: threads in priority order, so the match is the
// leftmost-first one Go's regexp reports, captures included, in time linear in the text for a fixed pattern.

import { CODES, regoError } from '../../core/errors.js';
import { isWordCp } from './classes.js';

const MAX_PROG = 100000;

class Compiler {
  constructor(pattern) {
    this.pattern = pattern;
    this.prog = [];
  }

  emit(inst) {
    if (this.prog.length >= MAX_PROG) {
      throw regoError(CODES.evalBuiltin, `error parsing regexp: expression too large: \`${this.pattern}\``);
    }
    this.prog.push(inst);
    return this.prog.length - 1;
  }

  compile(node) {
    this.emit({ op: 'save', slot: 0 });
    this.node(node);
    this.emit({ op: 'save', slot: 1 });
    this.emit({ op: 'match' });
    return this.prog;
  }

  node(node) {
    if (node.t === 'empty') return;
    if (node.t === 'char') { this.emit({ op: 'char', pred: node.pred }); return; }
    if (node.t === 'assert') { this.emit({ op: 'assert', kind: node.kind }); return; }
    if (node.t === 'concat') { for (const part of node.parts) this.node(part); return; }
    if (node.t === 'cap') {
      this.emit({ op: 'save', slot: node.index * 2 });
      this.node(node.node);
      this.emit({ op: 'save', slot: node.index * 2 + 1 });
      return;
    }
    if (node.t === 'alt') { this.alt(node.parts); return; }
    this.repeat(node);
  }

  alt(parts) {
    const jmps = [];
    for (let i = 0; i < parts.length - 1; i++) {
      const split = this.emit({ op: 'split', a: 0, b: 0 });
      this.prog[split].a = this.prog.length;
      this.node(parts[i]);
      jmps.push(this.emit({ op: 'jmp', to: 0 }));
      this.prog[split].b = this.prog.length;
    }
    this.node(parts[parts.length - 1]);
    for (const jmp of jmps) this.prog[jmp].to = this.prog.length;
  }

  star(node, greedy) {
    const split = this.emit({ op: 'split', a: 0, b: 0 });
    const body = this.prog.length;
    this.node(node);
    this.emit({ op: 'jmp', to: split });
    const end = this.prog.length;
    this.prog[split].a = greedy ? body : end;
    this.prog[split].b = greedy ? end : body;
  }

  plus(node, greedy) {
    const body = this.prog.length;
    this.node(node);
    const split = this.emit({ op: 'split', a: 0, b: 0 });
    const end = this.prog.length;
    this.prog[split].a = greedy ? body : end;
    this.prog[split].b = greedy ? end : body;
  }

  question(node, greedy) {
    const split = this.emit({ op: 'split', a: 0, b: 0 });
    const body = this.prog.length;
    this.node(node);
    const end = this.prog.length;
    this.prog[split].a = greedy ? body : end;
    this.prog[split].b = greedy ? end : body;
  }

  optional(node, count, greedy) {
    if (count === 0) return;
    const split = this.emit({ op: 'split', a: 0, b: 0 });
    const body = this.prog.length;
    this.node(node);
    this.optional(node, count - 1, greedy);
    const end = this.prog.length;
    this.prog[split].a = greedy ? body : end;
    this.prog[split].b = greedy ? end : body;
  }

  repeat(node) {
    const { min, max, greedy } = node;
    if (max === Infinity) {
      if (min === 0) { this.star(node.node, greedy); return; }
      for (let i = 0; i < min - 1; i++) this.node(node.node);
      this.plus(node.node, greedy);
      return;
    }
    for (let i = 0; i < min; i++) this.node(node.node);
    this.optional(node.node, max - min, greedy);
  }
}

function textCps(text) {
  const cps = [];
  const offsets = [0];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    cps.push(cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp);
    offsets.push(offsets[offsets.length - 1] + ch.length);
  }
  return { cps, offsets };
}

function assertOk(kind, cps, pos) {
  if (kind === 'bot') return pos === 0;
  if (kind === 'eot') return pos === cps.length;
  if (kind === 'bol') return pos === 0 || cps[pos - 1] === 0x0a;
  if (kind === 'eol') return pos === cps.length || cps[pos] === 0x0a;
  const boundary = isWordCp(cps[pos - 1]) !== isWordCp(cps[pos]);
  return kind === 'wordB' ? boundary : !boundary;
}

// Adds the epsilon closure of `pc` to `list` in priority order. One thread per char/match instruction (the
// highest-priority one) bounds the list by the program size; an epsilon instruction may be revisited with
// different captures, so an empty final iteration of a group still records its captures, but revisiting it with
// the same captures is the empty loop that must stop.
function addThread(prog, list, seen, pc, caps, cps, pos) {
  const stack = [[pc, caps]];
  while (stack.length > 0) {
    const [at, threadCaps] = stack.pop();
    const inst = prog[at];
    if (inst.op === 'char' || inst.op === 'match') {
      if (seen.list.has(at)) continue;
      seen.list.add(at);
    } else {
      const key = seen.eps.size > 20000 ? `${at}` : `${at}|${threadCaps.join(',')}`;
      if (seen.eps.has(key)) continue;
      seen.eps.add(key);
    }
    if (inst.op === 'jmp') {
      stack.push([inst.to, threadCaps]);
    } else if (inst.op === 'split') {
      stack.push([inst.b, threadCaps]);
      stack.push([inst.a, threadCaps]);
    } else if (inst.op === 'save') {
      const next = [...threadCaps];
      next[inst.slot] = pos;
      stack.push([at + 1, next]);
    } else if (inst.op === 'assert') {
      if (assertOk(inst.kind, cps, pos)) stack.push([at + 1, threadCaps]);
    } else {
      list.push({ pc: at, caps: threadCaps });
    }
  }
}

/**
 * Compiles a parsed pattern. The result's exec(text, from) searches `text` from the string index `from` for the
 * leftmost-first match and answers {index, end, groups} (string indexes; a group is [start, end] or null when it
 * did not participate), or null. groupCount and groupNames describe the capture groups.
 */
export function compileProgram(pattern, parsed) {
  const prog = new Compiler(pattern).compile(parsed.node);
  const slots = (parsed.groups + 1) * 2;
  let cacheText = null;
  let cache = null;

  function exec(text, from = 0) {
    if (text !== cacheText) {
      cacheText = text;
      cache = textCps(text);
    }
    const { cps, offsets } = cache;
    let start = offsets.findIndex((offset) => offset >= from);
    if (start === -1) start = cps.length;
    let list = [];
    let seen = { eps: new Set(), list: new Set() };
    let matched = null;
    for (let pos = start; pos <= cps.length; pos++) {
      if (matched === null) {
        addThread(prog, list, seen, 0, new Array(slots).fill(-1), cps, pos);
      }
      const next = [];
      const nextSeen = { eps: new Set(), list: new Set() };
      for (const thread of list) {
        const inst = prog[thread.pc];
        if (inst.op === 'match') {
          matched = thread.caps;
          break;
        }
        if (pos < cps.length && inst.pred(cps[pos])) {
          addThread(prog, next, nextSeen, thread.pc + 1, thread.caps, cps, pos + 1);
        }
      }
      list = next;
      seen = nextSeen;
      if (list.length === 0 && matched !== null) break;
    }
    if (matched === null) return null;
    const groups = [];
    for (let i = 1; i <= parsed.groups; i++) {
      const lo = matched[i * 2];
      const hi = matched[i * 2 + 1];
      groups.push(lo < 0 || hi < 0 ? null : [offsets[lo], offsets[hi]]);
    }
    return { index: offsets[matched[0]], end: offsets[matched[1]], groups };
  }

  return { exec, groupCount: parsed.groups, groupNames: parsed.names };
}
