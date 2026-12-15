# L033-recursion: rules that depend on themselves

The `recursion` compile stage, as OPA v1.23.0's `checkRuleRecursion` reads it. The rule graph
has an edge from a rule set to every rule set a `data` ref in one of its definitions may read:
the set the ref names, every set under a ref that stops above rules (`data.t`, and `data`
itself), and the set a ref extends past (`data.t.p.q` reads `p`). Function calls edge to the
function's rule set; a `with` target is replaced rather than read, while its value is read;
`else` links and comprehensions, negation and templates are read where they stand.

A dynamic segment makes the edge a may-be edge: `data[input.path]` in `package policy` is
`rule data.policy.rule may be recursive: data.policy.rule -> data.policy.rule
(data[input.path] refers to data.policy.rule if input.path is "policy")`. A segment the body
pins away from the value a cycle needs makes no edge at all — a ground assignment or equality,
membership of a ground collection (`some x in ["a", "b"]`), or a builtin result type that
cannot be the segment (`data.t[count([1])]`) — and one pinned into a collection is explained
with it: `name is "policy" (name is one of ["policy", "other"])`.

Every rule set on a cycle is reported with a cycle through it, in the order a depth-first walk
of the graph finishes them, so a mutual pair reports the second rule first. The stage runs
after safety and before the type checker, as OPA orders them; the core's own short-cycle check
inside its `modules` stage stands aside for it, so declarations, conflicts, undefined
functions and unsafe variables in the same program are reported first.
