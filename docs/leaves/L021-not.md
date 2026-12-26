# L021-not: Negation

`not expr`, as OPA v1.23.0 reads it: the literal holds once, binding nothing of its own, exactly
when the expression has no solution under the bindings around it. An undefined or `false`
expression makes it hold; any other value (`0`, `""`, `null`, an empty collection included) makes
it fail.

What OPA's compiler lifts out of the expression — nested calls, refs inside composites, a call's
ref arguments — is evaluated outside the negation first (`src/core/negation.js`), so
`not input.missing == 1` in a query is itself undefined while `not input.missing = 1` holds; in a
module `==` is read as `=` first, and a module that imports the keyword (`future.keywords.not`,
`future.keywords`, `rego.v2`) evaluates all of it inside the negation instead. A `with` modifier
applies to the negated expression. Assigning inside a negation is the compile error
`cannot assign vars inside negated expression`; a variable only the negated expression would bind
is unsafe; `not some …`, `not every …` and `not not …` are parse errors.

Parsing hands the literal to the logic leaf's `not` entry where it is registered, which reads the
explicit body `not { … }` and the group `not (…)` a keyword import allows (a negated set or
parenthesised term plainly where it does not), a `with` on the negated operand, and an `and`/`or`
chain after it. Without it, one plain expression literal — a term, the comma form of `in`, then
`=` or `:=` and a second term — is read here and marked negated.
