# L021-not: Negation

`not expr`, undefined as true, as OPA v1.23.0 reads it: the literal holds, once and binding
nothing of its own, exactly when the expression it negates has no solution under the bindings
around it — its term is undefined, every value it takes is `false`, or its explicit body has no
way to hold. What OPA's compiler takes out of a negated expression is evaluated outside it first
(`src/core/negation.js`); in a module that imports the keyword (`future.keywords.not`, all of
`future.keywords`, `rego.v2`) all of it is evaluated inside instead, and `not { ... }` /
`not (...)` read as an explicit body or a group, handed to the logic leaf's parser. Without that
import a `{` or `(` after `not` is a negated set, object or parenthesised term. A bare
`future.keywords` also enables `and` and `or` after the literal. The core negation is registered
at the first `not` read, in front of the membership leaf's older negated-member intercept, so a
negated member call keeps its lifts: `not 1 in input.xs` is undefined when `input.xs` is.
