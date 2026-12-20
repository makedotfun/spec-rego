# L022-some: `some x, y`

Declared locals and their scope, as OPA v1.23.0 reads them (parseSome): `some` followed by
variables separated by commas, and nothing else — a term that is no variable is a parse
error. The declaration binds nothing itself; it marks the names as locals of the body,
apart from every other name. The `locals` stage (L012-assign) rewrites and checks them:
declared twice is `var x declared above`, assigned before the declaration is
`var x assigned above`, and a declared name never used is `declared var x unused`. A bare
root document may be declared (`some input; input = 1` binds the local, not the document).

When `in` follows the first term, or the second of a comma pair, the literal is
membership iteration (L024-some-in) instead: the terms before the `in` are then patterns,
read tighter than `in` and handed to that leaf.

A declared local is bound by later literals. In a module, `some foo` then
`foo == input.foos[foo]` binds foo to the index whose element it equals: OPA's
rewriteEquals stage turns a module literal `a == b` into the unification `a = b` after
safety has judged `==` output-less (so `some x; x == 1` stays unsafe), and this leaf
performs that rewrite after every stage, over modules only — a query's `==` is untouched.
