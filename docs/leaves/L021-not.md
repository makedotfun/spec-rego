# L021-not: Negation

`not expr`, undefined as true, as OPA v1.23.0 reads it. A plain `not` negates the one
expression literal after it — a term, a call, a unification (`not x = 1`), a membership
(`not k, v in xs`) — and holds once, binding nothing, exactly when that expression has
no solution: a `false` or undefined expression does not hold, every other value does.
`some`, `every` and a second `not` are no expression, so `not some x`,
`not every x in xs { … }` and `not not x` are parse errors; an assignment under a plain
`not` is the compile error `cannot assign vars inside negated expression`. What OPA
lifts out of a negated expression is evaluated outside it (a ref inside a composite, a
nested call), so an undefined part there leaves the literal undefined; in a module that
imports the keyword all of it is evaluated inside, so an undefined part makes it hold.

In such a module (`import future.keywords.not`, all of `import future.keywords`, or
`import rego.v2`) the braces or parentheses right after `not` hold a body or a group
instead of a term: `not { input.a; input.b }`, `not (input.a or input.b)`. That reading
is handed to the logic-ops leaf's `not` entry in the `logic` syntax table, and the node
is a negated `And`/`Or` whose explicit side is a scope of its own: declarations inside
shadow outer ones, `some` and enumeration bind there, and nothing bound there escapes
(a variable bound only inside and read outside is the unsafe-variable error).
`import future.keywords` also enables `and`/`or` around and inside the negation.
Without the import the same text keeps its plain reading — `not {1, 2}` negates a set,
`not (x)` a parenthesised term — and a query, which imports nothing, reads it that way
too. A `with` modifier negates under its replacements, plain (`not input.a with input
as {}`) and over a body alike; a `with` on an operand of `and`/`or` is a parse error.
A builtin's failure inside a not-body leaves the body undefined, so the negation holds,
unless the query is strict.
