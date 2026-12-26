# L022-some

`some x, y` declared locals for the spec-rego campaign.

- Parsing: the `some` literal entry reads the first term tighter than `in`.
  A comma-separated list of variables is this leaf's `Some` literal; one or
  two terms followed by `in` (`some x in xs`, `some k, v in xs`,
  `some {"foo": x} in xs`) is handed to L024-some-in's `some in` entry with
  the terms already read. The second term is read speculatively and backed
  out of when no `in` follows. A non-variable in a declaration list is a
  parse error (`expected variable`).
- Evaluation: the declaration binds nothing; the literal holds once,
  yielding the environment unchanged, via both the `Some` node evaluator and
  a literal intercept.
- Scope, renaming, unused-declaration and redeclaration errors belong to
  the locals/declarations stages (L012-assign, L032-declarations).
