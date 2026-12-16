# L049-sets

Implements `&` (`and`), `|` (`or`), `intersection` and `union` in
`src/builtins/sets.js`, replacing the seed stub.

- `a & b` / `a | b`: intersection / union of two sets.
- `intersection(xs)` / `union(xs)`: `xs` is a set of sets; the result is the
  elements present in every member set / in any member set. An empty `xs`
  gives the empty set for both.
- Elements compare by value through `RegoSet`/`setOf`, so composites and
  equal numbers in different spellings (`1`, `1.0`) are one element, and
  results iterate in OPA's total order.
- Wrong operand types throw OPA's `eval_type_error` via `core/operands.js`
  (for example `and: operand 1 must be set but got array`, and
  `union: operand 1 must be set of sets but got set containing number`);
  strict versus undefined handling stays with the evaluator.
