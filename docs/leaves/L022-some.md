# L022-some

`some x, y` as OPA v1.23.0: the declaration binds nothing itself; it marks the variables as
locals of the body (renamed apart by the locals stage, L012-assign, which also raises OPA's
declaration errors), so later unifications bind them and a rule or document of the same name
is shadowed. When `in` follows the first term or a second one, the parse hands over to
L024-some-in, patterns included. A declared variable compared with a term mentioning it
(`some foo; foo == input.foos[foo]`) reads as OPA's fixpoint: the mentioning side is
evaluated first, binding the variable by iteration, and the comparison decides.
