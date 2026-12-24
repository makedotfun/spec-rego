# L033-recursion

The `recursion` compile stage: a rule set that depends on itself, directly or through any
number of other rule sets, is refused with OPA's `rego_recursion_error` at compile time,
whether or not the query demands the rule.

The dependency graph is the one the modules stage reads for the short cycles it refuses early:
an edge from a rule set to every rule set a `data` ref in its rules may read — a set at or
under the ref's path, or the set the ref extends past. A variable segment makes the edge a
may-be edge, explained in the message as OPA explains it (`data[x].p refers to data.test.p if
x is "test"`), and the cycle is then reported as `may be recursive`. A function's argument
patterns and a `with` modifier's target are not reads of the document and add no edge.

The first rule set on a cycle, in module file-name then source order, is the one reported, with
the cycle walked depth-first in edge order: `rule data.test.p is recursive: data.test.p ->
data.test.q -> data.test.r -> data.test.p`.
