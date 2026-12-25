# L033-recursion

The `recursion` compile stage: rules and functions that depend on themselves, directly or
through other rules, fail the compile with `rego_recursion_error`, as OPA v1.23.0's
`checkRecursion` reports them.

## What it does

- Builds the rule dependency graph (`src/compiler/recursion/graph.js`). A node is one rule head
  ref — package, name and path segments, a variable segment keeping its name, so `p[x].foo`
  and `p[x].bar` are different nodes and a general ref is labelled `data.test.p[x].foo`. A
  head segment that is neither scalar nor variable is labelled with its `__local<n>__`.
- An edge runs from a rule to every node a `data` ref in it may read: the node at the ref's
  path, a node under it (`data.test.p` reads `p.q`), and the node it extends past
  (`data.test.p.q` reads the complete rule `p`). Calls edge to the function they target.
  Refs in heads, keys, values, bodies, `else` chains, comprehensions, `every`, negation and
  `with` targets all count.
- One error per rule on a cycle, in definition order, each naming the cycle from that rule:
  `rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p`. A rule that
  only leads into a cycle is not reported; an unused recursive rule still fails.
- A dynamic segment makes a may-be edge, explained as OPA explains it:
  `rule data.test.p may be recursive: data.test.p -> data.test.p (data[input.path].p refers
  to data.test.p if input.path is "test")`, with `(x is one of [...])`, `(x comes from
  input.path)`, `(x is computed by concat)` and `(x is an argument of data.test.f)` where
  OPA writes them. An unbound variable in a body iterates every document, so that edge is a
  must edge; in a head it is a may-be edge.
- Narrowing: `x := "other"`, `x = "other"`, `some x in ["other"]` and chains through them
  leave no edge to `data.test.p`; narrowing to the one matching value is a must edge.

The modules stage's reduced short-cycle check (for the leaves before this one) is answered
with this stage's full verdict where it fires, so general-ref labels and narrowed dynamic
segments are this stage's to decide.
