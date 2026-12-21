# L021-not: Negation

`not expr` holds once, binding nothing of its own, exactly when the expression has no solution
under the bindings around it: undefined or false inside makes it hold, a defined non-false value
makes it fail. What OPA's compiler takes out of a negated expression is evaluated outside the
negation and binds in the surrounding body; under `future.keywords.not`, `future.keywords` or
`rego.v2` all of it is evaluated inside instead (the shared core's negation evaluation). A
negated explicit body or group, `not { ... }` and `not (...)`, is handed to the logic operators'
`not` entry.
