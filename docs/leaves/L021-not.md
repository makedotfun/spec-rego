# L021-not: negation

`not expr` holds once, exactly when the expression has no solution under the bindings around it
(core/negation.js): the terms OPA takes out of it are evaluated first, outside, in a module that
does not import the keyword, and all of it inside where the module imports
`future.keywords.not`, `future.keywords` or `rego.v2`. Nothing the expression binds is visible
after it beyond what the taken-out terms bound outside; a builtin's failure inside is undefined
unless the query is strict.

`not { … }` and `not (…)` are a negated explicit body or group only where one of those imports
enables them; L037-logic-ops reads that operand and answers the negated `And`/`Or`. Without the
import, `{ … }` after `not` is a set or object term and `( … )` a parenthesised term, suffixes
and operators included (`not ([1, 2])[0] == 2`).

Tests: `node --test test/L021-not.js`. Expected outcomes follow OPA v1.23.0.
