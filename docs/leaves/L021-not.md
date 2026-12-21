# L021-not

Implemented negation in `src/lang/not.js`: the `not` literal parse (one plain expression, negated,
the comma form of `in` included) and the `Not` node evaluator. `not { ... }` and `not (...)` hand
over to the `logic` table's `not` entry (L037) only where the module imports the keyword
(`future.keywords.not`, `future.keywords`, or `rego.v2`); without that import the braces and
parentheses keep their term reading. The module imports `core/negation.js`, so the lifted-out
evaluation of a negated expression stands from this leaf on.

- Public examples: L021-not 14/14 (was 13/14). All examples 1609/2172 passed, up from 1588, no
  regressions; the other 20 are L037-logic-ops composition cases over `not { ... }` / `not (...)`.
- `test/L021-not.js`: 9 tests over false/undefined, calls, comparisons, membership, lifting in a
  module and in a query, binding scope, builtin errors strict and not, `with`, body/group forms
  with and without the keyword import, and parse errors.
- Hidden cases remain unverified. The main risk is a negation form whose reading differs between
  OPA's parser and this parse (for example in a query, where no import stands), or composition
  with safety/declaration checks outside this leaf.
