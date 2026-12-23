# L033-recursion: rules and functions that depend on themselves

The `recursion` compile stage (DESIGN.md "Compile stages") registers
`checkRecursion(program)` and reports every rule definition — each `else` its own —
that depends on itself, as OPA v1.23.0's `checkRecursion` does over its rule graph
(`v1/ast/compile.go`). A reference selects every rule it may read: a ref that stops
above rules selects the whole extent under it, a ref past a rule reads into its value,
and a dynamic segment matches any one segment, subject to the remaining constant
segments agreeing. The cycle through a rule is found depth first, and a cycle that
passes only through refs selecting their target outright is certain:
`rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.p`, one error per rule
on a cycle, in source order.

A cycle through a ref's variable term is only possible, so it is reported as
`may be recursive` with the cause of its first dynamic edge: the ref, truncated to
the target's length, the values its terms need to select the target (at most two
conditions, else `could refer to`), and where those values come from — `input`, a
rule whose value is not known at compile time, a collection the variable is one of,
a builtin that computes it (a condition the builtin's result type rules out is
`could refer to`), or the head key or argument it is. A static cycle is reported
over a dynamic one when both exist.

Narrowing follows OPA: a variable a body binds ahead of a ref to a finite set of
constant values — by equality or assignment, by membership in a constant collection,
or through a ref into one — narrows which rules the ref may select, up to an
expansion of 64 concrete refs, past which the ref is left dynamic. A single narrowed
value selects outright. A variable the ref reaches first, mentioned nowhere ahead of
it, enumerates every child like a wildcard, so that cycle is certain; a variable
bound ahead of it, or repeated in the ref, is dynamic. Only bindings ahead of the
ref count, in the body as it stood before safety reordering where that order is
captured.

The core's modules stage reports a short cycle itself, ahead of the stages OPA runs
before recursion; that refusal is set aside so locals, conflicts, undefined
functions and safety report first, and so narrowing can clear a cycle the core's
simplified check would have reported.

Tests: `test/L033-recursion.js` (expected outcomes are OPA v1.23.0's).
