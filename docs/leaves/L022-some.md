# L022-some: `some x, y`

`some x, y` declares `x` and `y` as locals of the body it stands in. From there on each name is that local:
it shadows an outer binding, a rule or import of the name, a builtin a literal calls, and even a root
document (`some input`, `some data`), and a rule head sees the body's declarations. The declaration binds
nothing; a later literal binds the variable, by unification, by iterating a ref (`some x; input.a[x]`), or
inside a comparison whose other side iterates it (`some x; x == input.a[x]` binds `x` by the ref first, as
OPA's safety reading does). A query's result never shows a `some` among its expressions, and a bound
declared variable appears in the bindings under its source name.

A name already referenced, assigned or declared in the same body is a compile error (`var x referenced
above`, `var x assigned above`, `var x declared above`), a declaration nothing uses is `declared var x
unused` (a `some _` always is), and declaring a function's argument is `arg x redeclared`. A declared root
document that nothing binds is unsafe (`var input is unsafe`).

`some x in xs` and `some k, v in xs` are L024-some-in's iteration; this leaf's syntax entry reads them into
the `SomeIn` node, as it is the entry the parser reaches for `some`.
