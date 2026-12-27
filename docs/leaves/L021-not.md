# L021-not

Negation: `not expr`, undefined as true. The literal holds once, binding nothing outside it, exactly when the
expression after `not` has no solution under the bindings around it. Evaluation is the core's
(`core/negation.js`); this leaf reads the literal's syntax in `src/lang/not.js`: a plain negated expression
(`=` and `:=` included), a negated set/object/parenthesised term in plain Rego v1, and a standalone
`not { … }` / `not (…)` handed to the logic leaf's reader where the module enables it
(`import future.keywords`, `future.keywords.not`, or `rego.v2`).
