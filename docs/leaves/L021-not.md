# L021-not

Negation: `not expr`, undefined as true.

The literal holds once, binding nothing from inside it, exactly when the expression has no
solution under the bindings around it. What OPA's compiler takes out of the expression (nested
calls, refs in composites, call arguments, ref segments) is evaluated outside the negation
first, so an undefined part there leaves the literal undefined; a ref left in place is undefined
inside, which makes the negation hold. In a module importing `future.keywords.not`,
`future.keywords` or `rego.v2`, the whole expression is evaluated inside instead. That
evaluation is `src/core/negation.js`, brought in by this leaf.

Parsing reads one plain expression after `not` (term, comma-`in`, then `=`/`:=`), and hands
`not { … }` / `not (…)` to the logic leaf through the registry where the module enables it;
elsewhere braces and parentheses are the plain term, negated. `some` and `every` cannot be
negated, and neither can another `not`.
