# L021-not

Negation: `not expr` holds once exactly when the expression has no solution under the
surrounding bindings; undefined counts as no solution. Lifting of calls and dynamic
refs out of the expression is core/negation.js; `not { … }` / `not (…)` under the
keyword import is handed to the logic-ops leaf, and without the import those forms
keep their plain set/term reading.
