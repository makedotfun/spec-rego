# L033-recursion

Implemented the `recursion` compile stage in `src/compiler/recursion.js`, exporting
`checkRecursion(program)` and registering it as the `recursion` stage.

The dependency graph's nodes are rule sets. A data ref in a rule edges to every rule set it may read:
ground segments must agree where they overlap, a ref that stops above a rule set or runs past it reads
it whole, and a dynamic segment makes a may-be edge explained as OPA explains it
(`data[input.path] refers to data.policy.rule if input.path is "policy"`, including the written list a
`some x in [...]` variable is drawn from). A call of a user function edges to that function. A dynamic
segment a local binding narrows to known values (`x := "q"`, `some x in ["other"]`) only edges to the
rule sets those values can name. Every rule set on a cycle is reported in reverse order of first
appearance, each with a cycle through itself; a definite cycle is preferred over a may-be one. The
modules stage's reduced short-cycle check is suppressed so the cycle is reported here, after safety,
in full and at any length, whether or not the query demands it.

- `test/L033-recursion.js`: 9 tests, all passing (self/mutual/long/cross-package cycles, function
  recursion, whole-document reads, may-be explanations, narrowing, stage order).
- Full repository suite: same 9 pre-existing failures as the base tree, no new failures.
- Remaining risk: may-be explanations for dynamic segments beyond variables and refs (calls,
  arithmetic) follow the same `if <term> is <value>` shape but are not verified against OPA for every
  term form; narrowing covers literal assignment and written-list membership only.
