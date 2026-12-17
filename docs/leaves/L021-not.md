# L021-not: Negation

`not expr`, undefined as true, as OPA v1.23.0 reads it. The parse takes `not` and the expression
literal after it — never another keyword literal (`not not`, `not some`, `not every` are parse
errors) and never a trailing `and`/`or`, which wrap the negated literal from outside; under
rego.v2 a group or explicit body after `not` is handed to the logic leaf's `not` entry. The
evaluation is the core's (core/negation.js, imported here): what OPA's rewriter takes out of the
expression — its calls, the refs in composites and as call arguments, the ref sides of `=` — runs
first outside the negation, which then holds once exactly when the rest has no solution; in a
module importing the keyword everything is evaluated inside instead. Registering the leaf's node
also routes a negated literal carrying `with` through evalLiteral (core/landed.js), inside the
replaced documents, as OPA evaluates it.
