# L021-not: negation

`not expr` holds once, binding nothing of its own, exactly when `expr` has no solution under the
bindings around it: a false or undefined expression makes it hold, a true or defined one makes it
fail. What OPA's compiler lifts out of the expression is evaluated outside the negation first
(`src/core/negation.js`), so a ref variable bound around it stays bound and `not input.missing = 1`
holds. In a module importing `future.keywords.not`, `future.keywords` or `rego.v2`, the whole
expression is read inside the negation, and `not { ... }` / `not (...)` are an explicit body or a
group, handed to the logic leaf's `not` entry; without the import, braces and parentheses keep their
plain term reading.
