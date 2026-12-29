# L022-some

`some x, y` declares locals of the body it stands in. The syntax entry reads the
first term tighter than `in`; when `in` follows it, or the second term after a
comma, it hands over to the `some in` entry (L024) with the terms already read,
so patterns (`some {"a": v} in xs`, `some "a", v in obj`) reach it whole.
Otherwise every term must be a variable, and the literal is a `Some` node whose
evaluation yields the environment unchanged: the locals stage (L012) renames
the declared variables apart, and later literals bind them. A ref that names a
declared variable in its path binds it too, so `some foo; foo == input.foos[foo]`
binds `foo` to 1: a comparison whose left side reads a declared variable that
only a ref path on its right binds is turned around after the compile stages,
as OPA's dynamic-term rewrite evaluates the ref first.
