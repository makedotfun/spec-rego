# L021-not

Negation: `not expr`, undefined as true. The literal holds once, binding nothing of its own,
exactly when the expression has no solution under the bindings around it. What OPA's compiler
takes out of the expression (nested calls, refs inside composites, a call's ref arguments) is
evaluated outside the negation first, by `src/core/negation.js`; where the module imports
`future.keywords.not` (or `future.keywords`, or `rego.v2`) all of it is evaluated inside, so an
undefined part makes the negation hold.

`not { … }` and `not (…)` are the logic-ops leaf's explicit body and grouping, handed over
through the `logic` table's `not` key where the module enables them; elsewhere a `{` or `(`
after `not` starts the negated term itself. A negated membership call is the membership leaf's
and a negated `and`/`or` the logic-ops leaf's, each asked before this leaf's evaluator.
