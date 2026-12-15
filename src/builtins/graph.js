// L069-graph: graph.reachable, graph.reachable_paths. Its row is in DESIGN.md "Leaves".
//
// The graph is an object whose keys are the vertices and whose values are the neighbouring vertices, as a set or
// an array; the initial vertices are a set or an array. A vertex is only in the graph when it is a key of the
// object: an initial vertex or a neighbour with no key is not reachable, and a path that would step to one ends
// before it. An adjacency value that is neither a set nor an array (null in the conformance cases, which the type
// checker cannot see through input) reads as no neighbours. Vertices may be any value; equality is value equality.
//
// graph.reachable is the set of vertices reachable from the initial ones, each initial vertex that is in the graph
// included. graph.reachable_paths is the set of maximal paths (arrays of vertices) starting at an initial vertex:
// a path ends at a vertex with no neighbours, at a neighbour that is not in the graph (excluded), or at a neighbour
// already on the path (the repeated vertex excluded, so a cycle terminates). Shared ancestors are walked once per
// path, never pruned by a global visited set.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, keyOf, setOf } from '../core/value.js';

function checked(name, graph, initial) {
  if (!isObject(graph)) throw operandTypeError(name, 1, graph, 'object');
  if (!isArray(initial) && !isSet(initial)) throw operandTypeError(name, 2, initial, 'set', 'array');
  return [graph, isSet(initial) ? initial.values() : initial];
}

/** The neighbours of `node`: its adjacency set/array's elements, or none when absent or malformed. */
function neighbours(graph, node) {
  const adj = graph.get(node);
  if (isSet(adj)) return adj.values();
  if (isArray(adj)) return adj;
  return [];
}

function reachable([graph, initial]) {
  const [g, starts] = checked('graph.reachable', graph, initial);
  const seen = new Map();
  const stack = [...starts];
  while (stack.length > 0) {
    const node = stack.pop();
    const id = keyOf(node);
    if (seen.has(id) || !g.has(node)) continue;
    seen.set(id, node);
    for (const next of neighbours(g, node)) stack.push(next);
  }
  return setOf(seen.values());
}

function reachablePaths([graph, initial]) {
  const [g, starts] = checked('graph.reachable_paths', graph, initial);
  const paths = [];
  const stack = starts.filter((node) => g.has(node)).map((node) => [node]);
  while (stack.length > 0) {
    const path = stack.pop();
    const node = path[path.length - 1];
    const next = neighbours(g, node);
    if (next.length === 0) {
      paths.push(arrayOf(path));
      continue;
    }
    const onPath = new Set(path.map(keyOf));
    for (const neighbour of next) {
      if (!g.has(neighbour) || onPath.has(keyOf(neighbour))) paths.push(arrayOf(path));
      else stack.push([...path, neighbour]);
    }
  }
  return setOf(paths);
}

defineBuiltin('graph.reachable', { fn: reachable });
defineBuiltin('graph.reachable_paths', { fn: reachablePaths });
