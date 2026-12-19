# L022-some

`some x, y` declares local variables for the rest of the body. The literal
itself always holds exactly once and binds nothing; the locals stage renames
each declared variable apart from every other name in scope, so a declared
name shadows an outer one and later literals bind and read the renamed
variable. Declaration errors (declared twice, unused, shadowed above) belong
to the locals and declarations stages.

Parsing reads the first one or two terms tighter than `in`. When `in`
follows, the literal is `some … in` (L024-some-in) and the terms are handed
over as its key/value patterns, which need not be variables. Otherwise every
term must be a variable, and the literal is a `Some` node holding them.
