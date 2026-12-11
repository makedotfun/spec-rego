// The AST of parser.js, compiled to a Thompson NFA: instructions with priority splits (the first arm of
// a split is tried first, so greedy/lazy and alternation order give leftmost-first matching).

import { classTest } from './classes.js';
import { foldOrbit } from './runes.js';

/** Compile `ast` to a program: instructions, with save(0)/save(1) around the body and a match at the end. */
export function compileProgram(ast) {
  const prog = [];
  const emit = (ins) => {
    prog.push(ins);
    return prog.length - 1;
  };
  const patch = (outs, target) => {
    for (const [idx, arm] of outs) prog[idx][arm] = target;
  };
  const seq = (fa, fb) => {
    patch(fa.outs, fb.start);
    return { start: fa.start, outs: fb.outs };
  };

  /** One optional copy of `bodyNode`: the split's skip arm and the body's outs are the fragment's outs. */
  function compileOpt(bodyNode, greedy) {
    const split = emit({ op: 'split', x: null, y: null });
    const body = compile(bodyNode);
    if (greedy) {
      prog[split].x = body.start;
      return { start: split, outs: [[split, 'y'], ...body.outs] };
    }
    prog[split].y = body.start;
    return { start: split, outs: [[split, 'x'], ...body.outs] };
  }

  /** Zero or more copies of `bodyNode`. */
  function compileStar(bodyNode, greedy) {
    const split = emit({ op: 'split', x: null, y: null });
    const body = compile(bodyNode);
    const jmp = emit({ op: 'jmp', x: split });
    patch(body.outs, jmp);
    if (greedy) {
      prog[split].x = body.start;
      return { start: split, outs: [[split, 'y']] };
    }
    prog[split].y = body.start;
    return { start: split, outs: [[split, 'x']] };
  }

  /** One or more copies of `bodyNode`. */
  function compilePlus(bodyNode, greedy) {
    const body = compile(bodyNode);
    const split = emit({ op: 'split', x: null, y: null });
    patch(body.outs, split);
    if (greedy) {
      prog[split].x = body.start;
      return { start: body.start, outs: [[split, 'y']] };
    }
    prog[split].y = body.start;
    return { start: body.start, outs: [[split, 'x']] };
  }

  /** A repetition: mandatory copies, then optional copies (or a star for an unbounded tail). */
  function compileRep(node) {
    if (node.max === 0) return { start: prog.length, outs: [] };
    if (node.min === 0 && node.max === 1) return compileOpt(node.node, node.greedy);
    if (node.min === 0 && node.max === Infinity) return compileStar(node.node, node.greedy);
    if (node.min === 1 && node.max === Infinity) return compilePlus(node.node, node.greedy);
    let frag = null;
    for (let k = 0; k < node.min; k++) {
      const f = compile(node.node);
      frag = frag === null ? f : seq(frag, f);
    }
    if (node.max === Infinity) {
      const star = compileStar(node.node, node.greedy);
      frag = frag === null ? star : seq(frag, star);
      return frag;
    }
    for (let k = 0; k < node.max - node.min; k++) {
      const f = compileOpt(node.node, node.greedy);
      frag = frag === null ? f : seq(frag, f);
    }
    return frag;
  }

  /** An alternation: a split preferring the first branch, a jump over the rest. */
  function compileAlt(items) {
    if (items.length === 1) return compile(items[0]);
    const split = emit({ op: 'split', x: null, y: null });
    const first = compile(items[0]);
    const jmp = emit({ op: 'jmp', x: null });
    const rest = compileAlt(items.slice(1));
    prog[split].x = first.start;
    prog[split].y = rest.start;
    return { start: split, outs: [[jmp, 'x'], ...rest.outs] };
  }

  /** One AST node: {start, outs} where outs are [index, arm] slots to patch to the continuation. */
  function compile(node) {
    switch (node.k) {
      case 'empty':
        return { start: prog.length, outs: [] };
      case 'lit': {
        const test = node.fold
          ? ((orbit) => (cp) => orbit.includes(cp))(foldOrbit(node.cp))
          : (cp) => cp === node.cp;
        return { start: emit({ op: 'char', test }), outs: [] };
      }
      case 'cls':
        return { start: emit({ op: 'char', test: classTest(node.cls, node.fold) }), outs: [] };
      case 'dot': {
        const test = node.s ? () => true : (cp) => cp !== 10;
        return { start: emit({ op: 'char', test }), outs: [] };
      }
      case 'bot':
      case 'eot':
      case 'bol':
      case 'eol':
      case 'wb':
      case 'nwb':
        return { start: emit({ op: 'assert', kind: node.k }), outs: [] };
      case 'cat': {
        let frag = null;
        for (const item of node.items) {
          const f = compile(item);
          frag = frag === null ? f : seq(frag, f);
        }
        return frag === null ? { start: prog.length, outs: [] } : frag;
      }
      case 'alt':
        return compileAlt(node.items);
      case 'cap': {
        const s0 = emit({ op: 'save', slot: 2 * node.idx });
        const body = compile(node.node);
        const s1 = emit({ op: 'save', slot: 2 * node.idx + 1 });
        patch(body.outs, s1);
        return { start: s0, outs: [] };
      }
      case 'rep':
        return compileRep(node);
      default:
        throw new Error(`spec-rego: internal: no compiler for ${node.k}`);
    }
  }

  emit({ op: 'save', slot: 0 });
  const body = compile(ast);
  const s1 = emit({ op: 'save', slot: 1 });
  emit({ op: 'match' });
  patch(body.outs, s1);
  return prog;
}
