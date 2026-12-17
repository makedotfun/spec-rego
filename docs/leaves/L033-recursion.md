# L033-recursion

Recursion (DESIGN.md "Compile stages"): the `recursion` stage, `checkRecursion(program)` in
`src/compiler/recursion.js`, registered with `defineStage('recursion', checkRecursion)`; `src/modules.js`
already imports the module, so no shared file changes. It runs after `safety` and before `types`.

The graph's nodes are rule sets — every definition at one path, its `default` and its `else` chain included,
complete rules, functions and partial rules alike. An edge runs from a definition to every rule set a `data`
ref in it may read: the set at the ref, under it (`data.t` reads `data.t.p`), or above it (`data.t.p.q`
reads the rule `data.t.p`), through heads, bodies, comprehensions, `every`, negation, and `with` values and
targets; a function call's name is such a ref. Every rule set on a cycle is reported with
`rego_recursion_error`, in reverse definition order (modules in file-name order) — OPA reports the later of
two mutually recursive rules first — a certain cycle in preference to a may-be one:

```
rule data.t.q is recursive: data.t.q -> data.t.p -> data.t.q
rule data.t.p may be recursive: data.t.p -> data.t.p (data.t[x] refers to data.t.p if x is "p")
```

A ref segment that is not ground makes its edge a may-be edge, explained by the dynamic ref that closes the
cycle and the values its segments would need (`input.path is "p"`, `x is "t" and y is "p"`). What is known
of a segment can rule an edge out: a variable bound ahead of the ref (in the body, or anywhere in the body
for a head ref) to known values by `=`/`:=` against a ground term or by membership over a ground collection
(`some x in ["q"]`), a ground composite segment, or a builtin call whose result type cannot be the segment
(`data.t[count([1])]` cannot be `data.t.p`). A variable drawn from a list that still holds the segment
carries the list in its explanation: `x is "p" (x is one of ["p", "q"])`. A wildcard segment states no
condition. The known-value tracking is `src/compiler/recursion/known.js`.

The core's `modules` stage checks a part of this itself, before the stages OPA runs first, reporting only
the first short cycle; its type checks likewise run there, before this stage. When `modules` refuses a
program for recursion or with a type error, this leaf's review (`onStageError`) runs the intervening stages
(`locals`, `declarations`, `annotations`, `conflicts`, `functions`, `safety`) in their order — a refusal of
theirs stands, as OPA's would — and then answers with this stage's errors in the core's place, lifts a
recursion refusal the known values rule out, or lets a type refusal stand where no cycle is found. That
keeps safety, conflicts and undefined functions ahead of recursion, and recursion ahead of types, for cycles
of any length, reached by the query or not.
