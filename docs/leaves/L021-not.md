# L021-not: Negation

`not expr` holds exactly when `expr` does not: the inner expression is undefined, or every value it takes
is false. The inner expression sees the variables bound around it; nothing it binds escapes, so the literal
yields the environment it was given, unchanged, or nothing. Only the first way the inner expression can hold
is asked for. A builtin error set aside in non-strict evaluation makes the inner expression undefined, so the
negation holds; a conflict error, or a builtin error under strict evaluation, stops the query as anywhere
else. Assigning inside a negation (`not y := x`) is the compile error
`cannot assign vars inside negated expression`, raised by the locals stage.
