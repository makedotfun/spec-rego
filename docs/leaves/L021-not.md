# L021-not

`src/lang/not.js` reads a negated body literal and registers the shared
negation evaluator from `src/core/negation.js` as the `Not` node.

A plain negation contains an ordinary expression, including the comma form
of `in` and a trailing `=` or `:=`. Retaining `:=` in the AST allows the
locals stage to report OPA's assignment-inside-negation compile error.
Braces or parentheses are handed to the logic table's `not` entry when it is
available, preserving explicit-body and grouped forms in modules that enable
the keyword and plain set, object, or parenthesised terms elsewhere.

Evaluation is negation as failure: terms OPA lifts out of the expression run
outside it, while the remaining expression must have no solution. Modules
that import the future `not` keyword evaluate the whole expression inside
the negation, as implemented by the shared core evaluator.
