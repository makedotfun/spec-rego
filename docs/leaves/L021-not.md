# L021-not: Negation

`not expr` holds exactly when the expression has no solution under the bindings around it, as
OPA v1.23.0 evaluates it: a false or undefined expression makes the literal hold, a defined
non-false one makes it fail, and nothing the expression binds escapes it. What OPA's compiler
takes out of a negated expression — nested calls, the refs inside a composite, a call's ref
arguments, the dynamic segments of a ref that is a side of `=` or the whole expression — is
evaluated first, outside the negation, binding the variables of its refs in the body around
it, so an undefined taken-out part leaves the literal undefined (`not input.missing == 1` in a
query, where `==` is a call; in a module it is read as `=` first). In a module that imports the
keyword (`future.keywords.not`, all of `future.keywords`, `rego.v2`) all of it is evaluated
inside the negation instead, so an undefined part makes the literal hold. That evaluation is
`src/core/negation.js` with `src/core/negation-lift.js`, shared with the constructs whose
bodies hold negations; this leaf reads the literal and registers it as the `Not` node, so a
negated literal under `with` modifiers is evaluated under the replacements.

`not { … }` and `not (…)` in a module that enables them are the explicit-body and grouping
forms, handed to the logic leaf's `not` entry, which reads any `with` modifiers and `and`/`or`
chain that follow. Everywhere else `{` opens a set or object term and `(` a parenthesised
term, as in a query, which imports nothing. `not some …`, `not every …` and a doubled `not`
are parse errors; an assignment inside a negated expression and a variable only the negated
expression could bind are the compile stages' errors, as OPA's.
