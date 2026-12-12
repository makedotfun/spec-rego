// L069-graph: graph.reachable, graph.reachable_paths. A node counts only when it is a key of the graph;
// a neighbour value that is neither a set nor an array has no neighbours.
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';
import { RegoSet, arrayOf, keyOf, setOf } from '../core/value.js';

function initialOf(name, graph, initial) {
  operandOf(name, 1, graph, 'object');
  operandOf(name, 2, initial, 'set', 'array');
  return initial instanceof RegoSet ? initial.values() : initial;
}

function neighboursOf(graph, node) {
  if (!graph.has(node)) return null;
  const value = graph.get(node);
  if (value instanceof RegoSet) return value.values();
  if (Array.isArray(value)) return value;
  return [];
}

defineBuiltin('graph.reachable', {
  fn: ([graph, initial]) => {
    const queue = [...initialOf('graph.reachable', graph, initial)];
    const visited = new Map();
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i];
      const key = keyOf(node);
      if (visited.has(key)) continue;
      const neighbours = neighboursOf(graph, node);
      if (neighbours === null) continue;
      visited.set(key, node);
      queue.push(...neighbours);
    }
    return setOf(visited.values());
  },
});

defineBuiltin('graph.reachable_paths', {
  fn: ([graph, initial]) => {
    const starts = initialOf('graph.reachable_paths', graph, initial);
    const paths = [];
    const stack = starts.map((node) => [node]);
    while (stack.length > 0) {
      const path = stack.pop();
      const neighbours = neighboursOf(graph, path[path.length - 1]);
      if (neighbours === null) continue;
      const inPath = new Set(path.map(keyOf));
      const next = neighbours.filter((node) => !inPath.has(keyOf(node)));
      if (next.length === 0) {
        paths.push(arrayOf(path));
        continue;
      }
      for (let i = next.length - 1; i >= 0; i--) stack.push([...path, next[i]]);
    }
    return setOf(paths);
  },
});
