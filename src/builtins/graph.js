// L069-graph: graph.reachable, graph.reachable_paths.
// OPA's graph traversal builtins (topdown/graph.go): compute reachable nodes or acyclic paths
// in an adjacency object starting from an initial array or set of vertices.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, keyOf, setOf } from '../core/value.js';

function itemsOf(col) {
  return isSet(col) ? col.values() : col;
}

function neighborsOf(graph, node) {
  if (!graph.has(node)) return null;
  const raw = graph.get(node);
  if (isArray(raw)) return raw;
  if (isSet(raw)) return raw.values();
  return null;
}

function builtinGraphReachable([rawGraph, rawInitial]) {
  const graph = operandOf('graph.reachable', 1, rawGraph, 'object');
  const initial = operandOf('graph.reachable', 2, rawInitial, 'array', 'set');
  const seen = new Map();
  const queue = [];
  for (const node of itemsOf(initial)) {
    const key = keyOf(node);
    if (!seen.has(key) && graph.has(node)) {
      seen.set(key, node);
      queue.push(node);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const edges = neighborsOf(graph, queue[i]);
    if (edges === null) continue;
    for (const next of edges) {
      const key = keyOf(next);
      if (!seen.has(key)) {
        seen.set(key, next);
        queue.push(next);
      }
    }
  }
  return setOf([...seen.values()]);
}

function collectPaths(graph, node, path, inPath, out) {
  const edges = neighborsOf(graph, node);
  if (edges === null) {
    out.push(arrayOf(path));
    return;
  }
  let extended = false;
  for (const next of edges) {
    const key = keyOf(next);
    if (inPath.has(key)) continue;
    extended = true;
    inPath.add(key);
    collectPaths(graph, next, [...path, next], inPath, out);
    inPath.delete(key);
  }
  if (!extended) out.push(arrayOf(path));
}

function builtinGraphReachablePaths([rawGraph, rawInitial]) {
  const graph = operandOf('graph.reachable_paths', 1, rawGraph, 'object');
  const initial = operandOf('graph.reachable_paths', 2, rawInitial, 'array', 'set');
  const out = [];
  for (const node of itemsOf(initial)) {
    if (!graph.has(node)) continue;
    const key = keyOf(node);
    collectPaths(graph, node, [node], new Set([key]), out);
  }
  return setOf(out);
}

defineBuiltin('graph.reachable', { fn: builtinGraphReachable });
defineBuiltin('graph.reachable_paths', { fn: builtinGraphReachablePaths });
