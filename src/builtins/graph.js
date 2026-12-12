// L069-graph: graph.reachable, graph.reachable_paths. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/reachable.go. The graph (operand 1) is an object from a vertex to its neighbours, an array or a set of
// them; any other value under a vertex has no neighbours. The initial vertices (operand 2) are an array or a set,
// else the error names the type as `{array, set}`, braces and all, as OPA's single-type form writes it.
//
// - graph.reachable walks breadth first from the initial vertices and answers the set of vertices it reached. A vertex
//   counts only when it is a key of the graph, so an initial vertex the graph does not hold is not in the answer.
// - graph.reachable_paths answers the set of paths (arrays) from each initial vertex the graph holds: a path ends at a
//   vertex with no neighbours, before a neighbour the graph does not hold, or where it would close a cycle.

import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandTypeError } from '../core/operands.js';
import { arrayOf, isArray, isSet, keyOf, setOf } from '../core/value.js';

/** The neighbours under `edges`: an array's or a set's members, nothing for any other value. */
const neighboursOf = (edges) => (isArray(edges) || isSet(edges) ? [...edges] : []);

/** The checked operands: the graph object and the initial vertices, in OPA's order of errors. */
function operands(name, [graph, initial]) {
  operandOf(name, 1, graph, 'object');
  if (!isArray(initial) && !isSet(initial)) throw operandTypeError(name, 2, initial, '{array, set}');
  return [graph, [...initial]];
}

/** graph.reachable: breadth first over the graph, keeping each vertex the graph holds once (its first spelling). */
function reachable(args, { name }) {
  const [graph, queue] = operands(name, args);
  const reached = new Map();
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    const edges = graph.get(node);
    if (edges === undefined) continue;
    for (const neighbour of neighboursOf(edges)) if (!reached.has(keyOf(neighbour))) queue.push(neighbour);
    if (!reached.has(keyOf(node))) reached.set(keyOf(node), node);
  }
  return setOf(reached.values());
}

/** Adds to `out` every path from `root`, `path` being the vertices before it and `onPath` the set of them. */
function pathsFrom(graph, root, path, onPath, out) {
  const edges = graph.get(root);
  if (edges === undefined) {
    out.push(arrayOf(path));
    return;
  }
  const here = [...path, root];
  const neighbours = neighboursOf(edges);
  if (neighbours.length === 0) {
    out.push(arrayOf(here));
    return;
  }
  const visited = setOf([...onPath, root]);
  for (const neighbour of neighbours) {
    if (visited.has(neighbour)) out.push(arrayOf(here));
    else pathsFrom(graph, neighbour, here, visited, out);
  }
}

/** graph.reachable_paths: the set of paths from each initial vertex the graph holds. */
function reachablePaths(args, { name }) {
  const [graph, queue] = operands(name, args);
  const out = [];
  for (const node of queue) {
    const edges = graph.get(node);
    if (edges === undefined) continue;
    const neighbours = neighboursOf(edges);
    if (neighbours.length === 0) out.push(arrayOf([node]));
    for (const neighbour of neighbours) pathsFrom(graph, neighbour, [node], setOf([node]), out);
  }
  return setOf(out);
}

defineBuiltin('graph.reachable', { fn: reachable });
defineBuiltin('graph.reachable_paths', { fn: reachablePaths });
