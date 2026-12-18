# L021-not: Negation

`not` over one expression, as OPA v1.23.0 writes it: the literal holds exactly when the
expression under it has no solution, so undefined and false are both negated to true and
nothing binds. What OPA takes out of a negated expression — a nested call, a ref whose head
is a call or a composite term — is evaluated outside the negation by the core's negation
rewrite, which this leaf loads; a module importing `future.keywords.not`, `future.keywords`
or `rego.v2` evaluates all of it inside. A builtin error inside the negation is no solution
(recorded unless strict, raised when strict); a conflict is always raised. The explicit-body
`not { … }` and grouped `not (…)` forms, enabled by those same imports, are read by
L037-logic-ops's operand parser, which this leaf hands over to when a `{` or `(` follows and
no suffix makes it a plain term (`not ([1, 2])[0]` stays an expression); without the import
they are parse errors, as a set term under `not` is read as the set. An explicit body is a
scope of its own, so a declaration inside one shadows an outer variable of the same name;
where the declarations stage reads that scope off a mark the logic nodes do not carry, this
leaf marks them and asks the stage again, checking an explicit right side in the left's
place, so a refusal that stands is the program's own.
