# L018-ref-heads

General ref heads: `p.q[x].r := v`, `a.b contains x`, a variable or any other
term in any head segment before the last.

## Design

A ref rule set stands at its head's ground prefix and contributes a partial
object document. `src/lang/ref-heads.js` registers the `ref` rule evaluator
and intercepts `Ref` evaluation for refs whose path reaches a ref head; the
helpers split the work:

- `ref-heads/doc.js` — a document with provenance: a whole value, a partial
  object built key by key, or a partial set built element by element.
  Merging inserts in definition order; the pair of kinds decides whether
  they combine, must agree exactly, or conflict (`object keys must be
  unique`).
- `ref-heads/evaluate.js` — demand-driven evaluation of a rule-tree node:
  a demand is the ground key path the reader needs below the node, and only
  contributions and children under it are evaluated, so a direct lookup
  never sees a sibling branch's conflict or strict builtin error. Rule
  contributions come first, the children's extent after them. Under a
  partial parent, a complete child's default and else-branch values are
  pruned and its definitions' disagreement is the generic object conflict.
- `ref-heads/walk.js` — reading a `data` ref that reaches a ref head:
  ground segments extend the demand, a segment that must be evaluated
  extends it per key, and a variable segment iterates — at an extent node,
  key by key under each key's own demand.
- `ref-heads/conflicts.js` — the compile-time verdicts OPA gives a ref head:
  kind and ancestor conflicts, and recursion judged by the head's pattern,
  with messages naming the full head.
- `ref-heads/cache.js` — teaches the context cache to answer a ref rule
  set's whole value for readers that ask the cache alone.

An object rule and a ref rule on one path are one partial object in OPA, so
the two kinds share a rule set here.

## Semantics notes

- A `contains` element term may bind a head segment
  (`p[q] contains input.o[q]`), as a value term may.
- Equal keys written differently (`p[1].r` beside `p[1.0].s`) merge only
  when both sides are extents; when either holds rules the extent is absent.
- A builtin error inside a contribution makes it undefined and is set aside,
  or stops the query under strict builtin errors.

## Known limits

- Keyword rule heads (`if.foo := 1` and friends) fail at parse in
  parser-owned code; they are not this leaf's to fix.
- Iterating a package extent with no ref head below it stays the evaluation
  core's base-document reading until virtual documents (L019) land.
