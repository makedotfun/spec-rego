// L069-graph: graph.reachable, graph.reachable_paths. Its row is in DESIGN.md "Leaves".
//
// The graph is an object whose keys are the nodes and whose values are each node's neighbours, an array or a
// set of them; a value of any other kind (null in OPA's own cases) is a node with no neighbours. Only keys
// are nodes: an initial node the graph does not hold reaches nothing, and an edge to a non-key goes nowhere.
// reachable is the set of nodes the initial ones reach, themselves included; reachable_paths is the set of
// maximal paths from the initial nodes, no node twice on a path, a path ending where every neighbour is
// already on it or there are none.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, keyOf, setOf } from '../core/value.js';

/** The checked operands: the graph object and the initial nodes, an array or a set. */
function operands(name, [graph, initial]) {
  operandOf(name, 1, graph, 'object');
  operandOf(name, 2, initial, 'array', 'set');
  return [graph, isArray(initial) ? initial : initial.values()];
}

/** The neighbours of `node`: its array or set value's elements, else none. */
function neighbours(graph, node) {
  const value = graph.get(node);
  if (isArray(value)) return value;
  if (isSet(value)) return value.values();
  return [];
}

function reachable(name, args) {
  const [graph, initial] = operands(name, args);
  const seen = new Map();
  const queue = [...initial];
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    if (seen.has(keyOf(node)) || !graph.has(node)) continue;
    seen.set(keyOf(node), node);
    queue.push(...neighbours(graph, node));
  }
  return setOf(seen.values());
}

function reachablePaths(name, args) {
  const [graph, initial] = operands(name, args);
  const paths = [];
  // Depth-first over [path, onPath] frames; a frame whose neighbours are all on its path is a maximal path.
  const stack = initial.filter((node) => graph.has(node)).map((node) => [[node], new Set([keyOf(node)])]);
  while (stack.length !== 0) {
    const [path, onPath] = stack.pop();
    const next = neighbours(graph, path[path.length - 1])
      .filter((node) => graph.has(node) && !onPath.has(keyOf(node)));
    if (next.length === 0) {
      paths.push(arrayOf(path));
      continue;
    }
    for (const node of next) {
      stack.push([[...path, node], new Set([...onPath, keyOf(node)])]);
    }
  }
  return setOf(paths);
}

defineBuiltin('graph.reachable', { fn: (args, { name }) => reachable(name, args) });
defineBuiltin('graph.reachable_paths', { fn: (args, { name }) => reachablePaths(name, args) });
