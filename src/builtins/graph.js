// L069-graph (wave 3): graph.reachable and graph.reachable_paths.
//
// The graph is an object whose keys are the vertices and whose value at
// a vertex is its outgoing neighbours, as an array or a set. The
// initial vertices are given as an array or a set. Both builtins
// return a set: of vertices, and of paths (arrays of vertices).
//
// OPA's treatment of a graph that does not follow that shape, which the
// cases pin down:
//   - a graph that is not an object, or initial vertices that are
//     neither an array nor a set, is an operand type error;
//   - a vertex whose neighbours are neither an array nor a set (null,
//     a string, an object, ...) simply has no neighbours; it is not
//     an error, and the vertex itself still counts;
//   - a vertex that is not a key of the graph does not exist: an
//     initial vertex missing from the graph contributes nothing, and
//     an edge to a missing vertex leads nowhere. In reachable_paths
//     such an edge terminates its path, and the missing vertex is not
//     part of the path;
//   - in reachable_paths, an edge back to a vertex already on the
//     path terminates that path on the repeated vertex: the repeated
//     vertex is appended once and the path goes no further, so a
//     cycle a -> b -> c -> a from a gives the single path [a, b, c, a]
//     and a self-loop x -> x gives [x, x].
//
// Vertices are identified by value (keyOf), so 1 and 1.0 are one
// vertex, and any value at all may be a vertex. A vertex is reported
// with the spelling it was first reached by (from the initial vertices
// or from a neighbour list), as OPA's set insertion keeps it.
// Duplicate neighbours and duplicate initial vertices change nothing:
// neighbours are de-duplicated before they are followed, and the
// results are sets.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, keyOf, setOf } from '../core/value.js';

// The checked [graph, initial vertices] of one call. The graph is
// checked first, so it is the error reported when both are wrong.
function operandsOf(name, graph, initial) {
  operandOf(name, 1, graph, 'object');
  operandOf(name, 2, initial, 'array', 'set');
  return [graph, isArray(initial) ? initial : initial.values()];
}

// The neighbours of a vertex that is a key of the graph, de-duplicated
// by value in first-seen order. A neighbour value that is neither an
// array nor a set means no neighbours.
function neighboursOf(graph, vertex) {
  const listed = graph.get(vertex);
  const raw = isArray(listed) ? listed : isSet(listed) ? listed.values() : [];
  const seen = new Set();
  const neighbours = [];
  for (const neighbour of raw) {
    const id = keyOf(neighbour);
    if (!seen.has(id)) {
      seen.add(id);
      neighbours.push(neighbour);
    }
  }
  return neighbours;
}

function reachable(name, graph, initial) {
  const [checked, roots] = operandsOf(name, graph, initial);
  const found = new Map(); // keyOf(vertex) -> vertex as first reached
  const stack = [...roots];
  while (stack.length > 0) {
    const vertex = stack.pop();
    const id = keyOf(vertex);
    if (found.has(id) || !checked.has(vertex)) {
      continue;
    }
    found.set(id, vertex);
    for (const neighbour of neighboursOf(checked, vertex)) {
      stack.push(neighbour);
    }
  }
  return setOf(found.values());
}

function reachablePaths(name, graph, initial) {
  const [checked, roots] = operandsOf(name, graph, initial);
  const paths = [];
  // Depth-first over partial paths. Each partial path is extended by
  // every neighbour of its last vertex; a neighbour that is missing
  // from the graph ends the path without joining it, a neighbour
  // already on the path ends it by joining it once, and a vertex with
  // no neighbours at all ends the path as it stands.
  const stack = [];
  const seenRoots = new Set();
  for (const root of roots) {
    const id = keyOf(root);
    if (!seenRoots.has(id) && checked.has(root)) {
      seenRoots.add(id);
      stack.push([root]);
    }
  }
  while (stack.length > 0) {
    const path = stack.pop();
    const neighbours = neighboursOf(checked, path[path.length - 1]);
    if (neighbours.length === 0) {
      paths.push(arrayOf(path));
      continue;
    }
    const onPath = new Set(path.map((vertex) => keyOf(vertex)));
    for (const neighbour of neighbours) {
      if (!checked.has(neighbour)) {
        paths.push(arrayOf(path));
      } else if (onPath.has(keyOf(neighbour))) {
        paths.push(arrayOf([...path, neighbour]));
      } else {
        stack.push([...path, neighbour]);
      }
    }
  }
  return setOf(paths);
}

defineBuiltin('graph.reachable', {
  fn: ([graph, initial]) => reachable('graph.reachable', graph, initial),
});

defineBuiltin('graph.reachable_paths', {
  fn: ([graph, initial]) => reachablePaths('graph.reachable_paths', graph, initial),
});
