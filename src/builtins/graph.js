// L069-graph: graph.reachable and graph.reachable_paths matching OPA v1.23.0 semantics.

import { operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, keyOf, setOf } from '../core/value.js';

function verticesOf(collection) {
  if (isArray(collection)) return collection;
  if (isSet(collection)) return collection.values();
  return [];
}

function parseGraphArgs(name, args) {
  const graph = operandOf(name, 1, args[0], 'object');
  const initial = args[1];
  if (!isArray(initial) && !isSet(initial)) {
    throw operandTypeError(name, 2, initial, '{array, set}');
  }
  return { graph, roots: verticesOf(initial) };
}

function graphReachable(args, bctx) {
  const { graph, roots } = parseGraphArgs(bctx.name, args);
  const queue = [...roots];
  const reached = new Map();
  for (let head = 0; head < queue.length; head += 1) {
    const node = queue[head];
    const k = keyOf(node);
    if (reached.has(k)) continue;
    const edges = graph.get(node);
    if (edges === undefined) continue;
    reached.set(k, node);
    for (const neighbor of verticesOf(edges)) {
      if (!reached.has(keyOf(neighbor))) queue.push(neighbor);
    }
  }
  return setOf(reached.values());
}

function buildPaths(graph, root, path, results, reached) {
  const edges = graph.get(root);
  if (edges === undefined) {
    results.push(arrayOf(path));
    return;
  }
  const nextPath = [...path, root];
  const neighbors = verticesOf(edges);
  if (neighbors.length === 0) {
    results.push(arrayOf(nextPath));
    return;
  }
  const nextReached = new Set(reached);
  nextReached.add(keyOf(root));
  for (const neighbor of neighbors) {
    if (nextReached.has(keyOf(neighbor))) {
      results.push(arrayOf(nextPath));
    } else {
      buildPaths(graph, neighbor, nextPath, results, nextReached);
    }
  }
}

function graphReachablePaths(args, bctx) {
  const { graph, roots } = parseGraphArgs(bctx.name, args);
  const results = [];
  for (const node of roots) {
    const edges = graph.get(node);
    if (edges === undefined) continue;
    const neighbors = verticesOf(edges);
    if (neighbors.length === 0) {
      results.push(arrayOf([node]));
      continue;
    }
    const baseReached = new Set([keyOf(node)]);
    for (const neighbor of neighbors) {
      buildPaths(graph, neighbor, [node], results, baseReached);
    }
  }
  return setOf(results);
}

defineBuiltin('graph.reachable', { fn: graphReachable });
defineBuiltin('graph.reachable_paths', { fn: graphReachablePaths });
