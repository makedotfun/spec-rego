// L073-re2: the matching engine, a Pike VM over the tree parse.js builds. Threads run in
// leftmost-first (Perl) priority order, so alternation and greediness choose the match RE2
// chooses, captures included, in time linear in the text for a fixed pattern: no backtracking,
// so (a+)+$ cannot blow up. JavaScript's RegExp is used only as a one-code-point oracle for
// Unicode properties and case folding, never to match.

const MAX_INSTS = 3355443; // Go's compiled-size limit, 128<<20 / 40

const inRanges = (ranges, cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
const classSource = (ranges) => `[${ranges.map(([lo, hi]) => (lo === hi
  ? `\\u{${lo.toString(16)}}` : `\\u{${lo.toString(16)}}-\\u{${hi.toString(16)}}`)).join('')}]`;

// A one-code-point test for a literal or class node. Under (?i) Go adds every fold equivalent of
// the class, which is what a case-insensitive JS class or property escape tests; a negated item
// flips after folding, as Go folds first and negates second.
function charTest(node) {
  if (node.k === 'dot') return node.nl ? () => true : (cp) => cp !== 0x0a;
  if (node.k === 'lit') {
    if (!node.fold) return (cp) => cp === node.cp;
    const re = new RegExp(`\\u{${node.cp.toString(16)}}`, 'iu');
    return (cp, ch) => re.test(ch);
  }
  const items = node.items.map((item) => {
    let test;
    if (item.prop !== undefined) {
      const re = new RegExp(`\\p{${item.prop}}`, node.fold ? 'iu' : 'u');
      test = (cp, ch) => re.test(ch);
    } else if (node.fold && item.ranges.length > 0) {
      const re = new RegExp(classSource(item.ranges), 'iu');
      test = (cp, ch) => re.test(ch);
    } else {
      test = (cp) => inRanges(item.ranges, cp);
    }
    return item.neg ? (cp, ch) => !test(cp, ch) : test;
  });
  const any = (cp, ch) => items.some((test) => test(cp, ch));
  return node.neg ? (cp, ch) => !any(cp, ch) : any;
}

// Instructions: {op:'char', test} {op:'split', a, b} prefer a {op:'jmp', to} {op:'save', slot}
// {op:'assert', kind} {op:'match'}. Counted repetition expands, bounded by the parser's checks.
function compile(root, pattern) {
  const insts = [];
  const emit = (inst) => {
    if (insts.length >= MAX_INSTS) {
      throw new Error(`error parsing regexp: expression too large: \`${pattern}\``);
    }
    insts.push(inst);
    return insts.length - 1;
  };
  const build = (node) => {
    switch (node.k) {
      case 'empty': return;
      case 'lit': case 'class': case 'dot':
        emit({ op: 'char', test: charTest(node) });
        return;
      case 'assert': emit({ op: 'assert', kind: node.kind }); return;
      case 'concat': node.subs.forEach(build); return;
      case 'cap':
        emit({ op: 'save', slot: node.index * 2 });
        build(node.sub);
        emit({ op: 'save', slot: node.index * 2 + 1 });
        return;
      case 'alt': buildAlt(node.subs); return;
      case 'rep': buildRep(node); return;
      default: throw new Error(`re2: no such node ${node.k}`);
    }
  };
  const buildAlt = (subs) => {
    const jmps = [];
    subs.forEach((sub, i) => {
      if (i === subs.length - 1) { build(sub); return; }
      const split = emit({ op: 'split', a: insts.length + 1, b: 0 });
      build(sub);
      jmps.push(emit({ op: 'jmp', to: 0 }));
      insts[split].b = insts.length;
    });
    jmps.forEach((at) => { insts[at].to = insts.length; });
  };
  // A loop over one more copy of the body, preferring more copies or fewer by greediness; a
  // star is this alone, a plus or {n,} is this after the copies already built.
  const loop = (node) => {
    const split = emit({ op: 'split', a: 0, b: 0 });
    const body = insts.length;
    build(node.sub);
    emit({ op: 'jmp', to: split });
    const after = insts.length;
    insts[split].a = node.greedy ? body : after;
    insts[split].b = node.greedy ? after : body;
  };
  const buildRep = (node) => {
    for (let i = 0; i < node.min; i += 1) build(node.sub);
    if (node.max < 0) {
      loop(node);
      return;
    }
    // Optional copies nest, so (x{2,4}) prefers three copies before two, as Go's expansion does.
    const splits = [];
    for (let i = node.min; i < node.max; i += 1) {
      const split = emit({ op: 'split', a: 0, b: 0 });
      splits.push({ split, body: insts.length });
      build(node.sub);
    }
    const after = insts.length;
    for (const { split, body } of splits) {
      insts[split].a = node.greedy ? body : after;
      insts[split].b = node.greedy ? after : body;
    }
  };
  emit({ op: 'save', slot: 0 });
  build(root);
  emit({ op: 'save', slot: 1 });
  emit({ op: 'match' });
  return insts;
}

const isWord = (cp) => cp !== undefined
  && ((cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a)
    || cp === 0x5f || (cp >= 0x61 && cp <= 0x7a));

function holds(kind, cps, pos) {
  switch (kind) {
    case 'beginText': return pos === 0;
    case 'endText': return pos === cps.length;
    case 'beginLine': return pos === 0 || cps[pos - 1] === 0x0a;
    case 'endLine': return pos === cps.length || cps[pos] === 0x0a;
    case 'wordBoundary': return isWord(cps[pos - 1]) !== isWord(cps[pos]);
    default: return isWord(cps[pos - 1]) === isWord(cps[pos]);
  }
}

/**
 * Compiles the parsed tree to a matcher. exec(text, from) searches from the UTF-16 index `from`
 * (default 0) but anchors and word boundaries still see the whole text, and answers null or
 * {index, end, text, groups} with UTF-16 indices and groups[0] the whole match; a group that did
 * not take part is null.
 */
export function compileProgram(root, groupNames, pattern) {
  const insts = compile(root, pattern);
  const slots = groupNames.length * 2;
  const visited = new Int32Array(insts.length);
  let generation = 0;

  function exec(text, from = 0) {
    const cps = [];
    const offsets = [0];
    for (const ch of text) {
      cps.push(ch.codePointAt(0));
      offsets.push(offsets[offsets.length - 1] + ch.length);
    }
    let start = offsets.findIndex((o) => o >= from);
    if (start < 0) start = cps.length;

    // Epsilon closure in priority order; a pc is added once per position, which is what stops
    // empty loops and keeps the first, preferred way of reaching it.
    const add = (list, pc, pos, caps) => {
      if (visited[pc] === generation) return;
      visited[pc] = generation;
      const inst = insts[pc];
      if (inst.op === 'jmp') add(list, inst.to, pos, caps);
      else if (inst.op === 'split') {
        add(list, inst.a, pos, caps);
        add(list, inst.b, pos, caps);
      } else if (inst.op === 'save') {
        const next = caps.slice();
        next[inst.slot] = pos;
        add(list, pc + 1, pos, next);
      } else if (inst.op === 'assert') {
        if (holds(inst.kind, cps, pos)) add(list, pc + 1, pos, caps);
      } else list.push({ pc, caps });
    };

    let threads = [];
    let matched = null;
    generation += 1;
    let threadGeneration = generation;
    for (let pos = start; pos <= cps.length; pos += 1) {
      // A new start thread joins at the lowest priority, in the current list's generation so a
      // pc already threaded is not added twice.
      generation = threadGeneration;
      if (matched === null) {
        add(threads, 0, pos, new Array(slots).fill(-1));
      }
      const next = [];
      generation += 1;
      threadGeneration = generation;
      for (const thread of threads) {
        const inst = insts[thread.pc];
        if (inst.op === 'match') {
          matched = thread.caps;
          break; // lower-priority threads are cut; higher ones already moved on
        }
        if (pos < cps.length && inst.test(cps[pos], String.fromCodePoint(cps[pos]))) {
          add(next, thread.pc + 1, pos + 1, thread.caps);
        }
      }
      threads = next;
      if (threads.length === 0 && matched !== null) break;
      if (threads.length === 0 && pos === cps.length) break;
    }
    if (matched === null) return null;
    const groups = groupNames.map((_, i) => {
      const lo = matched[i * 2];
      const hi = matched[i * 2 + 1];
      if (lo < 0 || hi < 0) return null;
      const index = offsets[lo];
      const end = offsets[hi];
      return { index, end, text: text.slice(index, end) };
    });
    return { index: groups[0].index, end: groups[0].end, text: groups[0].text, groups };
  }

  return { exec };
}
