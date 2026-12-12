// A glob AST compiled to a small NFA and run over the value's code points as a set of live states, so matching
// is linear in the value for a fixed pattern however the wildcards nest.

function compile(node, separators, prog) {
  if (node.t === 'concat') {
    for (const part of node.parts) compile(part, separators, prog);
    return;
  }
  if (node.t === 'text') {
    for (const cp of node.cps) prog.push({ op: 'char', pred: (x) => x === cp });
    return;
  }
  if (node.t === 'single') {
    prog.push({ op: 'char', pred: (x) => !separators.has(x) });
    return;
  }
  if (node.t === 'class') {
    const { ranges, negated } = node;
    prog.push({
      op: 'char',
      pred: (x) => !separators.has(x)
        && (ranges.some(([lo, hi]) => x >= lo && x <= hi) !== negated),
    });
    return;
  }
  if (node.t === 'any' || node.t === 'super') {
    const split = prog.length;
    prog.push({ op: 'split', a: split + 1, b: 0 });
    prog.push({
      op: 'char',
      pred: node.t === 'super' ? () => true : (x) => !separators.has(x),
    });
    prog.push({ op: 'jmp', to: split });
    prog[split].b = prog.length;
    return;
  }
  const jmps = [];
  for (let i = 0; i < node.parts.length - 1; i++) {
    const split = prog.length;
    prog.push({ op: 'split', a: split + 1, b: 0 });
    compile(node.parts[i], separators, prog);
    jmps.push(prog.length);
    prog.push({ op: 'jmp', to: 0 });
    prog[split].b = prog.length;
  }
  compile(node.parts[node.parts.length - 1], separators, prog);
  for (const jmp of jmps) prog[jmp].to = prog.length;
}

function closure(prog, states) {
  const out = new Set();
  const stack = [...states];
  while (stack.length > 0) {
    const pc = stack.pop();
    if (out.has(pc)) continue;
    out.add(pc);
    const inst = prog[pc];
    if (inst.op === 'jmp') stack.push(inst.to);
    else if (inst.op === 'split') stack.push(inst.a, inst.b);
  }
  return out;
}

/** Whether the glob AST `node`, with delimiter code points `separators`, matches the whole of `value`. */
export function globMatches(node, separators, value) {
  const prog = [];
  compile(node, separators, prog);
  prog.push({ op: 'match' });
  let states = closure(prog, [0]);
  for (const ch of value) {
    const cp = ch.codePointAt(0);
    const next = [];
    for (const pc of states) {
      const inst = prog[pc];
      if (inst.op === 'char' && inst.pred(cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp)) next.push(pc + 1);
    }
    if (next.length === 0) return false;
    states = closure(prog, next);
  }
  return [...states].some((pc) => prog[pc].op === 'match');
}
