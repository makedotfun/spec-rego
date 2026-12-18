# L022-some: `some` declarations

`some x` and `some x, y`, declarations of locals, as OPA v1.23.0 writes them: the
declaration binds nothing and holds once, and the variable is bound by the body around it —
by unification, by a call's output, by a ref that iterates over it. The variables' scope and
its errors (declared above, referenced above, unused) are the locals and declarations
stages'. `some x in xs` and `some k, v in xs` are read here and handed to L024-some-in with
the key and value terms as written, patterns included. A declared variable may be read by
the very ref that binds it, as in `foo == input.foos[foo]`: OPA rewrites such a ref out of
the call so it iterates first, and this leaf does the same at evaluation time — when a call
reads a variable nothing has bound, the refs of the call that would bind it are evaluated
first, in dependency order, and the call is then read under each binding, so
`foo < input.foos[foo]`, a ref inside a nested call or a composite argument, and a
membership key all bind the same way. Declaring a root document (`some input`, `some data`)
shadows it from the declaration on: bare mentions after it read the variable, a `with`
target still names the document, and reading the declared root before anything binds it is
`var input is unsafe`, as for any variable.
