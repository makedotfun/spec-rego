# L021-not

Negation: `not expr` holds once, exactly when the expression has no solution under the bindings
around it, so a false value and an undefined ref both make it hold and nothing it binds escapes.
What OPA's compiler takes out of a negated expression (nested calls, dynamic ref segments) is
evaluated outside the `not` and leaves the literal undefined when it is undefined there; a module
that imports the keyword (`future.keywords.not`, `future.keywords`, `rego.v2`) evaluates the
whole expression inside instead. That reading lives in `src/core/negation.js` and
`src/core/negation-lift.js`; `src/lang/not.js` loads it, parses the negated literal, and hands
`not { ... }` / `not ( ... )` in a keyword-importing module over to the logic leaf's registered
`logic`/`not` entry. Without the import, `{` and `(` after `not` keep their plain reading.
