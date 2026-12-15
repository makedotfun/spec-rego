// L069-graph: `graph.reachable(graph, initial)` and `graph.reachable_paths(graph, initial)`.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, keyOf, setOf, typeName } from '../core/value.js';

function validateOperands(name, graph, initial) {
  operandOf(name, 1, graph, 'object');
  if (!isArray(initial) && !isSet(initial)) {
    throw operandError(name, 2, `must be {array, set} but got ${typeName(initial)}`);
  }
}

function neighborsOf(val) {
  if (isArray(val)) return val;
  if (isSet(val)) return val.values();
  return [];
}

function reachable([graph, initial]) {
  validateOperands('graph.reachable', graph, initial);
  const seen = new Set();
  const out = [];
  const queue = [...neighborsOf(initial)];
  let head = 0;
  while (head < queue.length) {
    const node = queue[head];
    head += 1;
    if (!graph.has(node)) continue;
    const id = keyOf(node);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(node);
    for (const next of neighborsOf(graph.get(node))) queue.push(next);
  }
  return setOf(out);
}

function traversePaths(graph, node, visited, path, out) {
  const neighbors = neighborsOf(graph.get(node));
  if (neighbors.length === 0) {
    out.push(arrayOf(path));
    return;
  }
  const nodeKey = keyOf(node);
  for (const next of neighbors) {
    const nextKey = keyOf(next);
    if (visited.has(nextKey) || !graph.has(next)) {
      out.push(arrayOf(path));
      continue;
    }
    const nextVisited = new Set(visited);
    nextVisited.add(nodeKey);
    nextVisited.add(nextKey);
    path.push(next);
    traversePaths(graph, next, nextVisited, path, out);
    path.pop();
  }
}

function reachablePaths([graph, initial]) {
  validateOperands('graph.reachable_paths', graph, initial);
  const out = [];
  for (const start of neighborsOf(initial)) {
    if (graph.has(start)) traversePaths(graph, start, new Set(), [start], out);
  }
  return setOf(out);
}

defineBuiltin('graph.reachable', { fn: reachable });
defineBuiltin('graph.reachable_paths', { fn: reachablePaths });
