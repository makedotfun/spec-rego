# L021-not: negation

`not expr` and `not { body }`, as OPA v1.23.0 evaluates them: the negated literal holds exactly when what it
negates does not — the inner expression undefined or `false`, or the explicit body with no way to hold. It
yields the environment it was given, once, or nothing; bindings made inside never escape, and only the first
way the inner literal holds is asked for. An error inside (a conflict, a builtin error under `strict`) halts
the query, as OPA's topdown negation does.

The evaluator stands in front of the core fallback (`intercept('literal', 'Not', …)`), which refuses a negated
call and `not false` outright. Parsing mirrors the parser core's keyword fallback for `not expr` — the same
term, the same `=`/`:=` call, `k, v in xs` left to the membership leaf's infix entry — and adds the explicit
body as a negated `And` literal, so resolution and the compile checks walk its body as they walk any other,
and stripping `negated` leaves the conjunction the body is. `with` modifiers stay the core's: they apply to
the whole negated literal before negation is asked.

Unsafe variables are the landed modules stage's check: a variable only the negation would bind
(`not x = 1`, `not data.q[x]`) is `rego_unsafe_var_error`, as OPA reports it. Reordering a body so a variable
bound after the negation is bound before it (`not a = f(1); a = f(2)`) is L031-safety's, not this leaf's.
