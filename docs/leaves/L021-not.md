# L021-not

`not expr` holds, once and binding nothing of its own, exactly when `expr` has no solution under the
bindings around it: an undefined expression and a `false` one both make it hold, and any holding value
makes it fail. What OPA lifts out of the expression is evaluated outside the negation, binding the
variables of its refs in the body around it; in a module importing the keyword (`future.keywords.not`,
`future.keywords` or `rego.v2`) all of it is evaluated inside instead, so an undefined part makes the
negation hold.

In such a module `not { … }` is a negated explicit body and `not (…)` a negated group, read by the logic
leaf; without the import the braces and parentheses keep their term reading, so `not {1, 2}` negates a set
term. A variable only the negated expression would bind is unsafe, as OPA's safety stage decides.
