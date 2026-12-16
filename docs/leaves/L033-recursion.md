# L033-recursion: Recursion

Rules and functions that depend on themselves, `rego_recursion_error`, as OPA v1.23.0's
`checkRecursion` over its dependency graph. A rule depends on every rule a data ref in its
body or head may select — a package ref on everything under it, a general ref head compared
past its ground prefix so sibling leaves under a variable do not collide, an else clause a
node of its own. A ref through a variable term depends only possibly, narrowed by the finite
constant values the body ahead of the ref binds that variable to (`some root in ["foo",
"bar"]` before `data[root].r` does not depend on every rule under data; a binding after the
ref does not narrow, and an unbound variable enumerates like a wildcard). Every rule on a
cycle is reported in location order; a cycle closing only through a variable term is "may be
recursive", with the cause: the ref, the values its terms need, and where a term gets its
value (the input, a rule, a collection, a builtin, a head key or argument) when that is
known, and "could refer to" when the cause cannot be stated that way. The graph is read from
the program as written, before safety reorders a body, and the core modules stage's reduced
short-cycle refusal is superseded so conflicts, undefined functions and unsafe variables
still report ahead of recursion, and type errors after it.
