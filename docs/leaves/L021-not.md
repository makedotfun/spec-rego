# L021-not

Negation: `not expr`, undefined as true.

- Parse: the parser core hands this leaf the consumed `not` token. Where
  L037-logic-ops is present, the literal is handed to its `logic`-table `not`
  entry, which reads a standalone `not { … }` / `not (…)` as a negated body
  or group in a module that enables it (`import rego.v2`,
  `import future.keywords.not`, `import future.keywords`), a plain negated
  expression otherwise, plus a trailing `with` and an `and`/`or` chain.
  Without that entry, one plain expression literal is read here as the core
  reads one (term, `k, v in xs` comma form, then `=` or `:=` and a second
  term) with `negated` set. An assignment under `not` is read as one and
  refused by the locals stage.
- Evaluate: importing `core/negation.js` puts OPA's negated-expression
  evaluation in front of the core's reduced answer: what the compiler takes
  out of the expression (nested calls, refs among a ref's segments) runs
  outside the negation, the rest holds exactly when it has no solution —
  undefined, `false`, and a non-strict builtin failure all count — and the
  literal yields the outer environment (with what the taken-out terms bound
  there), once. A negated `And`/`Or` is answered by L037-logic-ops.
- Safety reordering and unbound-variable errors for negated literals are
  L031-safety's; declared-local scope is L012-assign's.
