// L069-graph: graph.reachable, graph.reachable_paths. Its row is in DESIGN.md "Leaves".
// The graph is an object of node -> neighbours (set or array; anything else, null included, has
// no neighbours). Only nodes present as graph keys are reached: an initial node outside the
// graph contributes nothing. reachable is every reached node; reachable_paths is every maximal
// simple path from an initial node, ending where no unvisited neighbour remains.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, keyOf, setOf } from '../core/value.js';

function neighbours(graph, node) {
  if (!graph.has(node)) return null;
  const v = graph.get(node);
  return isSet(v) ? [...v.values()] : isArray(v) ? [...v] : [];
}

function checked(name, graph, initial) {
  operandOf(name, 1, graph, 'object');
  operandOf(name, 2, initial, 'set', 'array');
  return isSet(initial) ? [...initial.values()] : [...initial];
}

function reachable([graph, initial]) {
  const start = checked('graph.reachable', graph, initial);
  const seen = new Map();
  const stack = [...start];
  while (stack.length > 0) {
    const node = stack.pop();
    const id = keyOf(node);
    if (seen.has(id)) continue;
    const next = neighbours(graph, node);
    if (next === null) continue;
    seen.set(id, node);
    stack.push(...next);
  }
  return setOf(seen.values());
}

function reachablePaths([graph, initial]) {
  const start = checked('graph.reachable_paths', graph, initial);
  const paths = [];
  const seenPath = new Set();
  for (const first of start) {
    if (neighbours(graph, first) === null) continue;
    const stack = [{ node: first, path: [first], inPath: new Set([keyOf(first)]), next: null, i: 0 }];
    while (stack.length > 0) {
      const f = stack[stack.length - 1];
      // Extendable neighbours only: visited or nonexistent neighbours terminate the
      // path here (OPA: a reference to a nonexistent element ends the path, excluded).
      if (f.next === null) {
        f.next = neighbours(graph, f.node)
          .filter((n) => !f.inPath.has(keyOf(n)) && neighbours(graph, n) !== null);
      }
      if (f.i < f.next.length) {
        const node = f.next[f.i++];
        stack.push({
          node, path: [...f.path, node], inPath: new Set([...f.inPath, keyOf(node)]), next: null, i: 0,
        });
      } else {
        if (f.next.length === 0) {
          const id = keyOf(arrayOf(f.path));
          if (!seenPath.has(id)) { seenPath.add(id); paths.push(arrayOf(f.path)); }
        }
        stack.pop();
      }
    }
  }
  return setOf(paths);
}

defineBuiltin('graph.reachable', { fn: reachable });
defineBuiltin('graph.reachable_paths', { fn: reachablePaths });
