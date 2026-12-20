# L021-not: Negation

`not expr`, negation as failure, as OPA v1.23.0: the literal holds, once and binding nothing of
its own, exactly when the expression has no solution under the bindings around it. A false
value, an undefined ref and a failed unification make it hold; any solution makes it fail.
What OPA's compiler takes out of a negated expression before the negation runs — nested calls,
the refs inside a composite, a call's ref arguments, the segments of a ref that is a side of
`=` — is evaluated first, outside, once per value it takes, and the variables of its refs stay
bound around the negation; an undefined part taken out leaves the literal undefined
(`not input.missing == 1` in a query), while a ref left in place is undefined inside the
negation, which then holds (`not input.missing = 1`, and in a module `==` is read as `=` first
so it holds there too). A module importing `future.keywords.not`, all of `future.keywords` or
`rego.v2` evaluates all of it inside the negation instead. A variable read only inside the
negation is the safety stage's `var x is unsafe` (`rego_unsafe_var_error`); the body is
reordered so a variable another literal binds is bound before the negation reads it, and
nothing the negated expression binds escapes it. `:=` inside is
`cannot assign vars inside negated expression`; `not some` and `not every` are parse errors
(`illegal negation of 'some'` / `'every'`), as is a second `not`. A standalone `not { … }` or
`not (…)` is handed to L037-logic-ops' `logic` table entry, which reads an explicit body or a
group where the module enables that and a negated set, object or parenthesised term where it
does not; `not[0]` with no space is a ref over a variable named `not`. Registered as the
literal syntax `not` and the node evaluator `Not`; negated literals are answered in front of
the evaluation core by the core's intercept (brought in by L025-every), and this leaf's landing
tells the `with` leaves to evaluate a negated literal under their replacements.
