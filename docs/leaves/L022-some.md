# L022-some: `some x, y`

`some x, y` declares `x` and `y` as locals of the body it stands in, as OPA v1.23.0
reads it. The declaration binds nothing and always holds; from there on each name is a
new variable shadowing any outer one (a rule argument is the exception: redeclaring it
is `arg x redeclared`), the rest of the body binds it (`=`, a ref that iterates, a
builtin's output), and the rule head and a comprehension's head read it. A nested body
(a comprehension, an `every`, an `and`/`or` operand) may declare the same name again as
a local of its own. Declaring a name twice in one scope, assigning to it with `:=`,
referencing it before the declaration, and declaring one nothing uses are the
`locals`/`declarations` stages' compile errors (L012-assign, L032-declarations), which
read the `Some` nodes this leaf builds.

When `in` follows the first term, or the second after a comma, the literal is L024's
`some … in`: the terms read so far are patterns, not only variables
(`some {"foo": x} in xs`, `some "foo", x in obj`), read tighter than `in` itself, and
are handed to its `some in` syntax entry, which reads the domain. Without `in`, every
term of the list must be a variable: `some 1`, `some x, [y]`, `some x.y` and
`some (x)` are parse errors. `some input` and `some data` declare locals of those
names; a bare mention of the name after the declaration, in the body, a nested body or
the head, is that variable rather than the root document (a mention before it still
names the document), so those mentions are rewritten from root refs to variables once
the compile stages have passed.

The fixpoint shape of OPA's planner cases, `some foo; foo == input.foos[foo]`, also
holds: safety counts `foo` bound by the ref that iterates over it, so a comparison
whose left operand is an unbound variable that a ref segment of its right operand binds
is evaluated right operand first.
