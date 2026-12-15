# L049-sets

`&`, `|`, `intersection`, `union`, as OPA v1.23.0: `a & b` keeps the elements in both sets,
`a | b` the elements in either, and `intersection(xs)` / `union(xs)` fold those over a set of
sets. The empty set of sets gives the empty set for both folds (OPA's builtin behaviour, and
the examples' `intersection(set())` / `union(set())` cases), not a universal set. Elements
match by value through the core's `keyOf`, so arrays, objects and sets work as elements.
A non-set operand, or a non-set element of `xs`, is the core operand type error
(`and: operand 1 must be set but got array`,
`union: operand 1 must be set of sets but got set containing number`); operand 1 is checked
before operand 2, and strict versus undefined is the evaluator's business, as everywhere.
