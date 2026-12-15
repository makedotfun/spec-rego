# L020-base-virtual

Virtual over base documents: base data and rules under one path, merged.

## Semantics

Where a package node also stands over a base document, the document at that path
holds both sides. Its entries are the base entries the rules do not name and every
virtual child read over the base value under the child's own key, recursively, so
`data`, a package, and a nested package all merge at every depth: with
`package a.b` defining `p := 1` and base data `{"a": {"x": 1, "b": {"y": 2}}}`,
`data.a` is `{"b": {"p": 1, "y": 2}, "x": 1}`. An empty package over a base object
answers that object, and a package whose rules are all undefined still merges with
the base document under it.

A variable segment over such a node ranges over the union of the base keys and the
virtual children, in OPA's total order, a key held by both sides once: `data.a[k]`
above binds `b` to the merged `{"p": 1, "y": 2}` and `x` to `1`, and
`data.a[k].metadata` reaches a `metadata` held only in the base document, only in a
rule, or in a package that also holds base entries, each key once. An array base
ranges by index beside the virtual keys. A segment whose value is known only at run
time dispatches into the merged child it names, whether that child is a rule, a
base entry, or both, and is undefined when it names neither.

A rule's own document is not merged into from below. A defined complete or set rule
answers its value; an undefined rule and a function contribute no entry of their
own, so a base value under the same name stands. A partial object rule answers its
entries over the base entries under it, as its ground-key lookup already reads: a
key the rule gives is the rule's, a key it does not is the base document's, and a
child document beside the rule merges over the base value under the child's key.
An extent with no virtual entry at all leaves a non-object base value standing, as
an empty package does; an array base under a package with rule entries ranges by
index but does not appear in the package's object.

Ground and bound dispatch evaluates only the subtree it enters: a ground segment
descends into the one child it names, so a conflicting or failing rule in a sibling
subtree raises nothing. Enumerating a merged package, by contrast, reads the merged
document first, evaluating its virtual children in key order before any answer is
given, so the first conflict or strict builtin error in that order is the query's,
even when the rest of the ref would only have read another child. A child whose rule
fails with a builtin error is left out of the merged document when errors are not
strict, the base entries beside it standing.

A document replaced by `with data.… as …` is not merged at all: the replacement
shadows the virtual document at its path (a mocked partial object answers the mock
alone), while a merged document beside the replacement still merges, so mocking
`data.a.b` leaves `data.a[k].metadata` reaching the mock, the base-only packages,
and the virtual-only packages alike. That reading is L029-with-docs', whose ref
intercept stands in front of this leaf's; this leaf only answers the refs it
delegates.

Keys are read as the store reads a path where the base side is concerned: a numeric
virtual key merges over the base object entry its text names (`p[1].a := 10` over
base `{"p": {"1": {"b": 2}}}` makes `data.test.p[1]` answer `{"a": 10, "b": 2}`),
while the string key `"1"` still reads the base entry alone, and the two range as
distinct keys. Equal virtual keys written differently (`p[1]` beside `p[1.0]`) are
one merged entry: both children are read, the later child's document stands under
the first spelling, and a later child with no document of its own (an undefined rule,
a function) leaves the earlier child's standing, the base value under the key
standing only when neither gives one.

## Integration

- The leaf registers the design's `merge` hook: `merge(base, node, ctx)` is the
  document of a tree node with the base value merged under it, computed child by
  child in key order. A child's rule set is asked through the context's cache,
  which computes the complete, set, and ref-head kinds itself (a `default` answers
  through the cache too); a partial object set asked before its leaf's cache is in
  place is computed by that leaf's own evaluator and cached here. A child document
  below a partial object or a ref head (`p.q.r := 2` over base `p.q.s`) merges over
  the base value under the child's key.
- Refs into `data` are taken over with the evaluation core's
  `intercept('node', 'Ref', …)`, the same mechanism the landed leaves use, but only
  where the ref's ground prefix ends at a node where virtual documents and a base
  document both stand (an empty base object stands for none). Every other ref — a
  virtual document with no base under it, a base document with no rules over it, a
  ref into `input`, a local shadowing `data` — goes to L019-virtual-docs or the
  evaluation core unchanged.
- `with` replacements, several modifiers included, are L029-with-docs' (and a
  function replacement L030-with-functions'): their intercepts stand in front of
  this leaf's in the chain, answer at and below a replaced path from the
  replacement alone, and delegate every other ref here unchanged. This leaf
  registers no `with` handling of its own.
- No `src/core/**` file changes. The walk reuses the evaluation core's
  base-document and value steps (`src/eval/eval/lookup.js`) for the parts that are
  not merged documents.

## Known limits

- A rule whose path already holds a base value, or sits under a non-object base
  value, is refused before evaluation by the modules leaf's conflicting-rule check
  (`conflicting rule for data path … found`), as at the head this leaf builds on;
  the merge therefore never has to choose between a defined rule and a base value
  at the very same path, outside a function or an undefined rule, where the base
  value stands.
- A rule set with children of another kind beside it (a complete rule `p := 1`
  beside `p.q := 2`, a function beside `f.q := 2`) is refused before evaluation
  by the landed type check's rule-conflict error, as at the head this leaf builds
  on; the merge never sees such a node.
