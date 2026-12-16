# L021-not

Negation: `not expr`, undefined as true.

A negated literal holds when its expression has no value under the bindings around it: an undefined
expression and a `false` one both make it hold, and nothing the expression binds escapes. A builtin error
inside the negation makes it undefined instead of letting it succeed on the error, and under
`strict: true` the error is the answer, as OPA's topdown has it. In a query a negated call or composite
term is captured first — evaluated outside the negation — so an undefined term leaves the query undefined
while a plain negated ref still holds.

Every variable of a negated expression must be bound outside it, wildcards included (`var _ is unsafe`);
a variable bound by a literal after the negation counts, because bodies are reordered so producers run
first. In a module that enables the future keyword, `not { … }` negates a whole body and `not ( … )` a
grouped one; the body binds its own variables, none escape, and a declaration inside it that shadows an
outer name is renamed apart. `and` and `or` inside such a body join operand bodies, each a scope of its
own. Without the keyword, `not { … }` is a negated set term, as OPA parses it.

Registers: syntax `literal` `not`; node `Not`.
