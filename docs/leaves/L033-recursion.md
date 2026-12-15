# L033-recursion

Recursion: rules and functions that depend on themselves, `rego_recursion_error`.

## Semantics

The `recursion` compile stage builds the dependency graph of the rule sets in
the tree and refuses the program when a set can reach itself, whether or not
the query reads it:

- A set depends on every set a `data` ref in one of its definitions may read:
  the head ref's segments, the key, the value, the body (under `not` too), and
  the `else` chain. A function call's ref is such a ref, so a function is a
  node of the graph like any other rule, and rule–function–rule cycles are
  found the same way. Argument patterns are not read: they match a call's
  arguments, they do not read a document. A `with` target is replaced, not
  read, so it makes no edge; its replacement value does.
- A ref reads a set at or under its own path, and a set whose path it extends
  past: `data.test.p.q` depends on the set at `data.test.p`, and `data.test`
  depends on every set under it.
- A segment that is not a constant matches any one segment and makes the edge
  a may-be edge. A cycle through such an edge is reported as OPA reports it:
  `rule data.test.a may be recursive: data.test.a -> … -> data.test.a
  (data.test.d[x] refers to data.test.d.a if x is "a")`. A non-variable
  segment (`data.test.d[count([1])]`) is explained by nothing. An edge first
  met as may-be and later read for certain is no may-be edge.
- Otherwise the message is `rule data.test.p is recursive: data.test.p ->
  data.test.q -> data.test.r -> data.test.p`, a recursive function named the
  same way (`rule data.test.f is recursive: …`), as the modules stage already
  names a function reading itself.
- The first cycle is reported: rule sets in the order they are first defined
  (modules in file-name order, then source order), edges in the order the
  refs are met, depth-first. A case compares the first error OPA reports.

## Integration

- `checkRecursion(program)` in `src/compiler/recursion.js`, registered with
  `defineStage('recursion', …)`; it reads `program.tree` and the resolved
  modules the modules stage left, and imports only from `src/core/`
  (`ast-walk`, `errors`, `registry`, `rule-tree`, `text`, `value`). No core
  change.
- The modules stage already refuses the shortest cycles — a set reading
  itself, two sets reading each other — before this stage runs, because the
  landed leaves' cases need that much. What reaches this stage is every
  longer cycle; the graph here reads a definition the same way that stage
  does, so the cycle named is the one it would have named without its length
  limit, and no cycle is reported twice.
- Cycles the compiler cannot see (through a `with` replacement or base data)
  remain the runtime guards' (`function … is recursive` at evaluation), as
  before.
