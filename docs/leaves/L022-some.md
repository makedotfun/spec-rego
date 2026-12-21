# L022-some

`some x, y` declares locals of the enclosing body. The declaration binds nothing and holds once;
the locals stage (L012-assign) renames the declared names apart and reports the declaration
errors (`var x declared above`, `var x referenced above`, `var x assigned above`,
`arg x redeclared`, `declared var x unused`), so this leaf is the reading of the literal.

The first one or two terms are read tighter than `in`. When `in` follows, they are handed to the
`some … in` entry as its key/value patterns, which may be any term (`some {"foo": x} in xs`,
`some "foo", x in obj`). Otherwise each term must be a variable, however many are declared
(`some x, y, z`); a scalar, a collection or a ref in the list is a parse error, as is a `with`
modifier on the declaration.

A bare `input` or `data` in the list is the variable of that name. A module's rule may not
declare either (`variables must not shadow input (use a different variable name)`); a query may,
and from the declaration on the bare name in that body reads as the local, not the document. A
declared wildcard (`some _`) is not an unused variable.
