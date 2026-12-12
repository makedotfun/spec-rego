# L069-graph

`graph.reachable`, `graph.reachable_paths`.

The graph is an object whose keys are the nodes and whose values are each node's neighbours, an array or a
set of them; a value of any other kind (null in OPA's own cases) is a node with no neighbours. Only keys
are nodes: an initial node the graph does not hold reaches nothing, and an edge to a non-key goes nowhere.

`graph.reachable(graph, initial)` is the set of nodes the initial ones reach, themselves included.
`graph.reachable_paths(graph, initial)` is the set of maximal paths from the initial nodes, no node twice
on a path, a path ending where every neighbour is already on it or there are none.

A graph that is not an object, or initial nodes that are neither array nor set, is the operand type error.
