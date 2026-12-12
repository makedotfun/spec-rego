# L018-ref-heads

General ref heads: `p.q[x].r := v`, `a.b contains x`, variables anywhere in a head.

A rule whose head has a variable (or any non-ground term) before its last segment, or a `contains`
rule whose head is not all ground, is a **ref** rule set. It lives in the rule tree at its head's
ground prefix (`p.q[x].r := v` in `package test` sits at `data.test.p.q`), and its whole value is
the object its definitions build, merged with the documents of the tree nodes under it.

## Semantics (OPA v1.23.0)

Each definition contributes (head path, value) entries: the head's dynamic terms run first, in
order, each binding what it binds, and the value (or, for `contains`, the key) is read under the
env they leave behind. A rule without a value contributes `true`. Entries merge into one object:

- A rule's value is whole. An entry whose path runs into another entry's value, a second value at
  a path that already holds a different one, or a value where deeper entries already stand, is
  `eval_conflict_error` with message `object keys must be unique`.
- Entries whose paths diverge merge, so `p[q].r := 1` beside `p.a.s := 2` gives
  `{"a": {"r": 1, "s": 2}}`. Entries at one path with equal values agree.
- Two sets at one path union: a `contains` ref rule's members join a set rule's members under the
  same key (`p[q] contains r` beside `p.b contains "foo"`).
- A child document merges by its kind: a complete or set rule set's value is a whole leaf, an
  object rule set's value splits by its keys, a rule-less child's extent splits by path, and a
  nested ref rule set's entries merge in place.
- A ref rule set with no entries at all (no definition holds, no child document) is undefined.

## Files

- `src/lang/ref-heads.js` — the evaluator, registered as the `ref` rule entry's `value`.
- `src/core/env.js` — the rule cache answers `ref` rule sets through that entry, as it already
  does for `set` and `complete` (one condition, no other behaviour changed).
- `test/L018-ref-heads.js` — the merge, conflict, set-union, deep-query, input-var and
  never-holds cases.

## Scope note

Keyword rule heads (`default.foo`, `import.foo`, `else.foo`, `if.foo`, `not.foo`, …) are parsed by
the L003 parser, which this leaf does not own: the eleven public examples that need those parse
shapes (`ex3`–`ex14`) stay failing here, and the desk's file rule (`DESIGN.md` "What a pull
request must meet", rule 5) refuses parser files in an L018 pull request. The hidden cases for
this leaf are passable without them; see `gate-run.md` in the build directory.
