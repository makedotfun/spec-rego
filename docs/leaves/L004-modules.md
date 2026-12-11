# L004-modules — Modules into a program

`compileProgram` (core) runs the `modules` stage, which builds the rule tree and resolves call targets. The stage
is registered only by this leaf; the seed registers no other stage, so a G01 program compiles without safety
reordering and without type errors.

## The rule tree

`program.tree` is the node of `data`; a node is `{key, path, children, rules}`. `children` is a Map keyed "as
written": a number by its text (so `p[1]` is found by `data.test.p[1]` and not by `data.test.p[1.0]`), any other
key by `keyOf`. `rules` is the rule set `{path, kind, rules, default}` or `null`.

- Modules are taken in file-name order (`module-10.rego` before `module-2.rego`, lexical sort of
  `module-<i>.rego`); that order decides conflict-message order and which spelling of equal values stands.
- A package with no rules is still a node (`data.test` over `package test` alone is `{}`).
- A rule's place is its package path plus its head ref's ground prefix: the head var's name, then its leading
  ground segments (a variable ends it). `package a.b` with `p.q[x] := 1` puts an `object` rule set at `a.b.p.q`.
- `treeNodeAt(tree, path)` returns the node at a path of key values (a number segment is a `RegoNumber`), or
  `undefined`.

## Call resolution

Each call's `target` resolves to a catalogue builtin (`{kind: 'builtin', name}`) or a tree function
(`{kind: 'function', path}`). An unresolvable call target at eval time is a wiring bug (an `InternalError`),
since undefined functions are L035's compile-time error.

## Files

- `src/compiler/modules.js` — the `modules` stage, `treeNodeAt(tree, path)`, `childKey(value)`.
- `test/L004-modules.js`.
