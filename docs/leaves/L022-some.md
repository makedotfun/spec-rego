# L022-some

`some x, y` declares local variables in the body it stands in. The
declaration binds nothing by itself: the variables are bound by the literals
around it, in whatever order safety puts them, and the rule's head sees them
too. A declared variable shadows a rule, an import, a builtin name and even a
root document of the same name (`some input; input = 1` reads the local, while
`with input as …` still names the document). A nested body — a comprehension,
an `every` body, a braced `and`/`or` operand — declares its own variable of
the name when it says `some` again, and captures the outer one otherwise.

The declaration is no expression of a query's answer: `some x; x = 1` answers
with the one expression `x = 1` and the binding of `x`. A declared variable
that a ref names is bound by iterating that ref, so
`some foo; foo == input.foos[foo]` over `{"foos": [2, 1, 0]}` binds `foo`
to `1`.

Declaring a name twice, assigning or referencing it above the declaration,
redeclaring a function's argument, calling a function a declaration shadows,
and declaring a variable nothing uses are OPA's compile errors
(`var x declared above`, `declared var x unused`, …); a declared variable
nothing binds is `var x is unsafe`. Only variables may be declared, no `with`
may follow the declaration, and `in` after one or two terms is the
`some … in` literal instead, patterns included.
