# L033-recursion

The `recursion` compile stage: a rule set that reads its own document, directly or
through other rule sets, fails compilation with `rego_recursion_error`, matching
OPA v1.23.0.

- Nodes are rule sets, keyed by their head pattern: a variable head segment keeps its
  place, so `p[x].foo` and `p[x].bar` are different sets and do not collide. Every
  definition (default and `else` chains included) contributes the data refs it reads,
  as resolved by the modules stage, so package-local names, imports and function calls
  all arrive as data refs. A bare `data` read depends on every rule set.
- A document a `with` modifier replaces is not read inside that literal; the
  replacement value is read in the outer context and does count.
- An edge is certain when every shared segment is ground and equal, or the ref is a
  ground prefix/extension of the target. A dynamic segment inside the target's length
  makes it a may-edge, explained with the values that would close the reference
  (`data[input.path] refers to data.test.p if input.path is "test"`). A variable
  narrowed by its own body (`some name in ["test", "other"]`, `name := "test"`) is
  narrowed in the graph too: values excluding the target rule the edge out, one value
  makes it certain, and several are named (`name is one of ["test", "other"]`).
- Every rule set on a cycle is reported, later definitions first, as
  `rule <ref> is|may be recursive: <ref> -> ... -> <ref>`.
- The modules stage carries a reduced recursion check (first short cycle only) for
  leaves that landed earlier; this leaf supersedes that error through `onStageError`
  so the stages between run in OPA's order (safety before recursion, types after) and
  this stage reports in full.

`src/compiler/recursion/graph.js` holds the graph as plain data (edge compatibility,
cycle search); `src/compiler/recursion.js` reads the program into it and registers the
stage.
