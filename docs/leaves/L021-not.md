# L021-not: Negation

`not expr` holds once, binding nothing, exactly when the expression after `not` has no solution
under the bindings around it; an undefined expression therefore makes it hold. The core's negation
(`src/core/negation.js`) evaluates the negated expression; this leaf reads the literal.

In a module that imports the keyword (`future.keywords.not`, all of `future.keywords`, or
`rego.v2`), `not { ... }` negates the body in braces and `not (...)` the grouped literal, handed
to the logic leaf's reading registered under the `logic` table's `not` key. Without the import,
`{ ... }` keeps its plain reading as a set or object term and `(...)` as a parenthesised term,
each negated as any other expression. A `with` modifier after the literal applies to the negated
expression.
