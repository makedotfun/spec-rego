# L021-not: Negation

`not expr` holds once, exactly when `expr` has no solution under the bindings around it;
undefined is no solution, so `not input.missing` holds, and a `false` value does not hold
positively either. Nothing bound inside the negation is visible after it.

The leaf registers the `not` literal syntax and the `Not` node, and loads the shared core's
negation reading (`src/core/negation.js`): the variables of the expression's refs are bound
outside the negation first, as OPA's compiler lifts them, unless the module imports the keyword
(`future.keywords.not`, `future.keywords`, or `rego.v2`), in which case the whole expression
is evaluated inside and an undefined part makes the negation hold.

With the keyword imported, `not { … }` and `not (…)` are a negated body or group, handed to
the `logic` table's `not` entry. Without the import they are the negation of a set or
parenthesised term.
