# L022-some: `some x, y`

`some x, y` declares locals in the body it stands in, as OPA v1.23.0 reads it. The
declaration itself binds nothing and holds once; the literals around it bind the variables,
which shadow any outer variable, rule, import or root document of the same name from the
declaration to the end of the body, a rule's head included. One or two terms followed by
`in` is L024-some-in's literal instead, handed to its entry with the terms read tighter
than `in`; a bare root document in a pattern place there (`some input in xs`) is the
variable it declares. Otherwise every term after `some` must be a variable, a bare
`input` or `data` counting as one. The declaration errors — declared twice, referenced or
assigned above, an argument redeclared, declared but unused, a called function shadowed —
are the locals and declarations stages', which already read a `Some` node.

A declared root document is named apart before the compile stages and written back after
them, so safety reorders for it and the type checker gives it a local's type, while a
query's bindings still name it as written; a mention before the declaration and a `with`
target remain the document's. A call's arguments are likewise evaluated under the envs
their iterating refs bind first (`core/iteration.js` `ready`, as a composite's elements
already were), so `some foo` then `foo == input.foos[foo]` binds `foo` by the ref and
compares it, as OPA's dynamic-term rewrite does.
