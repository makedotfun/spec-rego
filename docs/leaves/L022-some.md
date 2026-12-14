# L022-some: `some x, y`

`some x, y` declares its variables as locals of its body, as OPA v1.23.0 writes
it: they shadow a variable of the same name around the body, the rule head sees
them, and the literals that follow bind them — a ref that iterates over a
declared local included, so `some foo; foo == input.foos[foo]` binds `foo` to
the index whose value it equals. The declaration itself binds nothing, holds
once, and is no expression of a query's result. A later `:=`, a second `some`,
a use before the declaration and a declared variable nothing uses are the
compile errors of the locals and declarations stages. `some input` and
`some data` shadow the root documents in their scope; reading one through a ref
before anything binds it is the unsafe-variable error. When `in` follows, or
the first term is a pattern, the literal is `some … in` and its own leaf reads
it. Evaluated by intercept in front of the evaluation core, whose own `Some`
answer keeps an outer binding of the declared name and shows the declaration as
a query expression.
