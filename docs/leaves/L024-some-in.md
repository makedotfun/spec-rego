# L024-some-in: `some … in`

`some x in xs` and `some k, v in xs`, iteration with patterns, as OPA v1.23.0 writes it: a
call of `internal.member_2` / `internal.member_3` with the key and value declared, rewritten
to a unification of the value pattern with `domain[key]`. The domain is evaluated once per
value it takes; an array's pairs are its indices and elements, an object's its entries in
key order, a set's each member with itself, and any other domain (or an undefined one)
yields nothing. Each pair is matched against the key and value terms, which are patterns,
not only variables (`some {"foo": x} in xs`, `some "foo", x in obj`), binding as unification
does; repeated elements yield repeated envs. The key and value are read tighter than `in`,
the domain as a whole term. The declared variables' scope and its errors are the locals
stage's. Evaluated by intercept in front of the evaluation core, whose own SomeIn answer
skips a key over an object.

A pattern that matches no pair is only undefined when the domain's type is not known —
`some [a, b] in input.xs` over `[[1]]` yields nothing. The `match error` is the type
checker's: a pattern that can never match the key or element type of a domain this leaf can
type exactly (a collection literal, a local, rule or function with a typed value term, a
ref into one, a comprehension, a builtin result) is refused after the compile stages, in
`src/lang/some-in/static-match.js`; a domain it cannot type is `any` and left to evaluation.
