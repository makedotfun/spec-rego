# L011-functions

Functions: `f(x) := y if …`, `f(x) if …` (true), several definitions, arguments matched
as patterns, the output argument, and the conflict error. Every definition is tried on
the argument values — patterns bind and destructure, bodies run under a fresh Env — and
the definitions must agree, or the call is OPA's `eval_conflict_error`. A value the
output argument `f(x, y)` cannot take counts as not given: it takes no part in a
conflict, and the function's default (L008) answers when every value is refused that
way, as it does when no definition answers at all. A builtin error inside a definition
leaves the other definitions to answer, unless strict builtin errors are on.
