# L069-graph: graph.reachable, graph.reachable_paths

The graph is an object whose keys are the vertices and whose values are the neighbouring vertices, as a set or an
array; the initial vertices are a set or an array. Vertices may be any value and are compared by value, so `1` and
`2.0`-style spellings of one number, and composite keys such as arrays, are one vertex.

A vertex is in the graph only when it is a key of the object. `graph.reachable` answers the set of vertices
reachable from the initial ones, initial vertices that are in the graph included; an initial vertex or a neighbour
with no key is not reachable and is never stepped through. `graph.reachable_paths` answers the set of maximal paths
(arrays of vertices) starting at an initial vertex in the graph: a path ends at a vertex with no neighbours, at a
neighbour that is not in the graph (excluded), or at a neighbour already on the path (the repeated vertex excluded,
so a cycle terminates and a self-loop answers the one-vertex path). A shared ancestor is walked once per path; no
global visited set prunes a later path through it.

An adjacency value that is neither a set nor an array — `null` in the conformance cases, which the type checker
cannot see through `input` — reads as no neighbours rather than an error. The operands themselves are checked: a
graph that is not an object, or initial vertices that are neither a set nor an array, is an `eval_type_error`
naming the operand, undefined in a non-strict query as builtin errors are.
