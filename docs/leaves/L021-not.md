# L021-not

`not expr` holds once, binding nothing, exactly when the expression has no solution under the bindings
around it: `false` and undefined both make it hold, any other value makes it fail. Safety requires the
variables it reads to be bound around it (or reorders the body so they are); nothing bound inside is
visible after it, and `not x := 1` is `cannot assign vars inside negated expression`.

A plain negated expression is one expression literal marked negated; `with` modifiers and any `and`/`or`
after it belong to the literal as a whole. `not { … }` and `not (…)` are handed to the `logic` table's
`not` entry (L037-logic-ops): an explicit body or a group in a module that imports
`future.keywords.not`, all of `future.keywords`, or `rego.v2`, and a negated set or parenthesised term
otherwise. `not some x`, `not every …` and `not not …` are parse errors.

Evaluation is the core negation intercept: what OPA's compiler takes out of the expression (nested
calls, refs in composites, a call's ref arguments) is evaluated outside the negation, binding the
variables of its refs there, so an undefined part there leaves the literal undefined
(`not input.missing == 1` in a query); in a module that imports the keyword all of it is evaluated
inside, so an undefined part makes the literal hold (`not 1 / 0 == 1` under `future.keywords.not`).
