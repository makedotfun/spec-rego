# L022-some

`some x, y` declares locals for the body it stands in. The parser reads the first term
and a second after a comma, each tighter than `in`; when `in` follows, the terms go to
L024-some-in (whose key and value may be patterns), and otherwise they must be
variables alone. The declaration itself binds nothing and yields the env once; the
locals and declarations stages judge redeclaration, assignment above, and unused
declared variables.

A declared variable compared against a term naming it inside a ref
(`some foo; foo == input.foos[foo]`) is bound by iterating that ref, whichever side of
the comparison it stands on: the comparison intercepts evaluate the other side first
and compare under each env it binds. Comparisons whose variable is already bound are
left to the core.
