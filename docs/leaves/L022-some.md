# L022-some: `some x, y`

`some x, y` declares locals of its body, shadowing outer names, and binds nothing itself;
the locals and declarations stages hold its errors (declared or assigned above, a
reference above it, a declared variable unused). The terms before an `in` are patterns,
read tighter than `in` and handed to `some … in` (L024-some-in), so `some {"foo": x} in
xs` and `some "foo", x in obj` parse; without `in` each term must be a variable.

A declared local is bound by the body as any local is, including by a ref that indexes
by it, which iterates: `some foo; foo == input.foos[foo]` holds for the index that is its
own element. Safety reads a literal that way, but a call's arguments are read left to
right, so the ref or call nested in a literal that mentions a `some` variable is taken
out before the literal (`__local_some<N>__ = input.foos[foo]`), as OPA's
RewriteDynamicTerms takes it out, and the literal then only checks. Nothing is taken out
of a negated literal or a pattern. A chain whose literals bind each other's variables
only through their refs (`a == xs[b]; b == ys[a]`) is refused by safety read whole; a
copy with the terms taken out is checked first, and the refusal stands unless that copy
is safe. The query's own literals keep their number and text, as the result shows both:
what is taken out of one is sequenced inside its term, under a wildcard name no binding
shows.
