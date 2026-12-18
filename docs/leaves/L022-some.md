## L022-some: `some x, y`

`some x, y` declares `x` and `y` as new locals of the body it stands in, from
that literal to the body's end, shadowing any outer variable, rule or import
of the same name. The declaration binds nothing and always holds; the
variables are bound by the literals after it (unification, iteration, a
builtin's output), and a rule head sees them as it sees the body's other
locals.

The parser entry reads the terms after `some` tighter than `in`. When `in`
follows the first term, or the second of two, the literal is `some … in` and
is handed to that entry (L024-some-in) with its key and value terms as read,
patterns included (`some {"foo": x} in xs`, `some "foo", x in obj`).
Otherwise every term must be a variable, and three or more terms before an
`in` is a parse error.

Scope and its errors are the compile stages' over the `Some` node: `locals`
(L012-assign) renames a declared local apart and refuses a name declared
twice, assigned or referenced before its declaration, a function's argument
redeclared, and a declared variable nothing uses (`declared var x unused`);
`safety` (L031) reorders the body so a declared variable is bound before it
is read, and reports one that nothing binds as unsafe.
