# L021-not: Negation

`not expr` holds, once and binding nothing of its own, exactly when `expr` has no solution under the bindings
around it, as OPA v1.23.0 evaluates it: `false` and undefined make it hold, and every other defined value, and
any binding of the expression's variables that makes it hold, make it fail. What OPA's compiler takes out of a
negated expression before the negation runs (nested calls, the refs inside composites and among a ref's
segments) is evaluated outside it, so an undefined or failing part there leaves the whole literal undefined;
in a module that imports the keyword (`future.keywords.not`, all of `future.keywords`, or `rego.v2`) all of it
is evaluated inside instead, so an undefined part makes it hold. That lifting is the core's
(`src/core/negation.js`), answering a negated expression in front of the core evaluator; this leaf parses the
literal, answers a negated literal of any other kind by the absence of a solution, and hands `not { … }` and
`not (…)` to L037-logic-ops' `logic` entry for `not` in a module that imports the keyword. Without that
import a `{` after `not` is a set, object or comprehension term and a `(` a parenthesised term. A builtin
error inside the expression is the call's undefined, so the negation holds unless strict, when it stops the
query; an error in a part taken out leaves the literal undefined, or stops the query strict. Safety (L031)
reorders a body so the variables a negated expression reads are bound before it, and nothing it binds is an
output of it.
