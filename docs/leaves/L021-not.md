# L021-not

Negation as OPA v1.23.0: `not expr` holds once, binding nothing of its own, exactly when the
expression has no solution under the surrounding bindings — false and undefined both make it
hold. What OPA's compiler lifts out of the expression is evaluated outside the negation first
(core/negation-lift.js), so `not input.missing == 1` is undefined in a query but holds in a
module, where `==` is read as `=`; in a module importing `future.keywords.not`,
`future.keywords` or `rego.v2` everything is evaluated inside instead, and `not { … }` /
`not (…)` read as a negated body or group through the logic leaf's entry.
