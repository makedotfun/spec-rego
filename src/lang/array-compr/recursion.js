// A cycle of function calls is OPA's recursion error, reported before safety; a cycle of rule references
// is not (safety speaks first there). The modules stage reports its unsafe refusal first either way, so
// the array-compr review asks here before it speaks.

import { walk } from '../../core/ast-walk.js';
import { CODES, regoError } from '../../core/errors.js';
import { orderedModules } from './locals.js';

// A cycle of function calls is OPA's recursion error, reported before safety; a cycle of rule references
// is not (safety speaks first there).
export function functionRecursion(program) {
  const functions = new Map();
  for (const mod of orderedModules(program.modules)) {
    for (const rule of mod.rules) {
      if (!rule.args) continue;
      const path = [...mod.package.path.map((s) => s.value), rule.ref.head.name,
        ...rule.ref.path.filter((s) => s.kind === 'Scalar').map((s) => s.value)];
      functions.set(path.join('.'), { path, rules: [] });
    }
  }
  const edges = new Map([...functions.keys()].map((key) => [key, new Set()]));
  for (const mod of orderedModules(program.modules)) {
    for (const rule of mod.rules) {
      if (!rule.args) continue;
      const from = [...mod.package.path.map((s) => s.value), rule.ref.head.name,
        ...rule.ref.path.filter((s) => s.kind === 'Scalar').map((s) => s.value)].join('.');
      for (let link = rule; link !== null; link = link.else) {
        walk([link.value, link.key, ...link.body].filter((n) => n !== null && n !== undefined), (node) => {
          if (node?.kind === 'Call' && node.target?.kind === 'function') {
            const to = node.target.path.join('.');
            if (functions.has(to)) edges.get(from).add(to);
          }
          return true;
        });
      }
    }
  }
  const state = new Map();
  const stack = [];
  const visit = (key) => {
    state.set(key, 'open');
    stack.push(key);
    for (const next of edges.get(key)) {
      if (state.get(next) === 'open') return [...stack.slice(stack.indexOf(next)), next];
      if (!state.has(next)) {
        const found = visit(next);
        if (found !== null) return found;
      }
    }
    stack.pop();
    state.set(key, 'done');
    return null;
  };
  for (const key of functions.keys()) {
    if (state.has(key)) continue;
    const cycle = visit(key);
    if (cycle !== null) {
      const dotted = (k) => `data.${k}`;
      return regoError(CODES.recursion, `rule ${dotted(cycle[0])} is recursive: ${cycle.map(dotted).join(' -> ')}`);
    }
  }
  return null;
}

