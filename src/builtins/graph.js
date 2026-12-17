// L069-graph: graph.reachable and graph.reachable_paths. Its row is in DESIGN.md "Leaves".
//
// Ported from OPA v1.23.0 v1/topdown/reachable.go; Open Policy Agent is copyright The OPA Authors, Apache License 2.0
// (NOTICE.md). graph.reachable walks the graph breadth first from the initial vertices, keeping
// every vertex it found an edge list for (a vertex the graph does not name is never reached, though its edges are
// not followed either). graph.reachable_paths builds, for each edge of each initial vertex, every path from there
// until a vertex with no edges, a vertex off the graph (the path stops before it) or a vertex already on the path
// (the path stops at it). An edge list is an array or a set; any other value gives no edges, and a graph value that
// is no object, or initial vertices that are neither array nor set, is a type error.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, keyOf, setOf } from '../core/value.js';

/** The vertices of an edge list: an array's elements or a set's; any other value has none. */
function verticesOf(collection) {
  if (isArray(collection)) return collection;
  if (isSet(collection)) return collection.values();
  return [];
}

/** The initial vertices of operand 2 (an array or set), or a type error in OPA's words. */
function initialVertices(name, operand) {
  if (isArray(operand)) return [...operand];
  if (isSet(operand)) return [...operand.values()];
  throw operandTypeError(name, 2, operand, '{array, set}');
}

function reachable([graphValue, initial]) {
  if (!isObject(graphValue)) throw operandTypeError('graph.reachable', 1, graphValue, 'object');
  const queue = initialVertices('graph.reachable', initial);
  const seen = new Set();
  const reached = [];
  for (let i = 0; i < queue.length; i += 1) {
    const node = queue[i];
    const edges = graphValue.get(node);
    if (edges === undefined) continue;
    for (const neighbor of verticesOf(edges)) {
      if (!seen.has(keyOf(neighbor))) queue.push(neighbor);
    }
    markSeen(seen, reached, node);
  }
  return setOf(reached);
}

function markSeen(seen, reached, node) {
  const id = keyOf(node);
  if (seen.has(id)) return;
  seen.add(id);
  reached.push(node);
}

/** OPA's pathBuilder: appends to `paths` every path from `root` on under `path`. */
function buildPaths(graph, root, path, paths, reached) {
  const edges = graph.get(root);
  if (edges === undefined) {
    paths.push(arrayOf(path));
    return;
  }
  const here = [...path, root];
  if (verticesOf(edges).length === 0) {
    paths.push(arrayOf(here));
    return;
  }
  const onPath = new Set(reached);
  onPath.add(keyOf(root));
  for (const neighbor of verticesOf(edges)) {
    if (onPath.has(keyOf(neighbor))) paths.push(arrayOf(here));
    else buildPaths(graph, neighbor, here, paths, onPath);
  }
}

function reachablePaths([graphValue, initial]) {
  if (!isObject(graphValue)) throw operandTypeError('graph.reachable_paths', 1, graphValue, 'object');
  const queue = initialVertices('graph.reachable_paths', initial);
  const paths = [];
  for (const node of queue) {
    const edges = graphValue.get(node);
    if (edges === undefined) continue;
    const neighbors = [...verticesOf(edges)];
    if (neighbors.length === 0) {
      paths.push(arrayOf([node]));
      continue;
    }
    for (const neighbor of neighbors) buildPaths(graphValue, neighbor, [node], paths, new Set([keyOf(node)]));
  }
  return setOf(paths);
}

defineBuiltin('graph.reachable', { fn: reachable });
defineBuiltin('graph.reachable_paths', { fn: reachablePaths });
