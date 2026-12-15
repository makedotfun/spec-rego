# L019-virtual-docs

Virtual documents: a ref that stops above rules (a package as an object), variables in refs
over the rule tree, dynamic dispatch.

## Semantics

The document above a set of rules is an object of the documents below it. The extent of a
rule-tree node holds one entry per child: a complete rule's value, a partial set or object
(its empty value included), a general ref rule's object, a `default` behind an otherwise
undefined rule, or, for a child with no rules of its own, that child's extent. So an empty
package is `{}`, the packages above a lone function are objects holding objects
(`default p.q.r.f(x) := 100` makes `data.test` answer `{"p": {"q": {"r": {}}}}`), and the
root `data` is the object of every package. Two things contribute no entry: a function,
which is not a document, and a complete rule that is undefined. A child whose rule fails
with a builtin error is left out the same way when errors are not strict, and stops the
query when they are.

A variable segment enumerates those entries at any depth: `data[k]`, `data.test[k]`,
`data.test[k][j]` and deeper all read the node's extent first and then walk on in it, in
key order (OPA's total order, so `null`, `true`, `1`, `"a"`), whether the children are
rules, packages, or a mix. Enumerating a package therefore evaluates every child in key
order before an answer is given: a conflicting rule, or a strict builtin error, anywhere
under the enumerated node is the query's error, even when the rest of the ref would only
have read another child. A segment whose value is known only at run time — a bound
variable, `input.k`, a ref that iterates — dispatches to the child it names, and is
undefined when it names no document: a missing key, an undefined rule, or a function.

Ground and bound dispatch evaluates only the subtree it enters. A ground segment descends
into the one child it names, so `data.test.y.b.c` answers without evaluating a conflicting
or failing rule under a sibling, and one ground key of a partial object rule is evaluated
alone, a conflict on another key raising nothing. Reading the whole extent, by contrast,
evaluates every child, in key order, so the first conflict or strict builtin error in that
order is the query's.

Keys are read as written where the tree distinguishes spellings: `p[1].a := 10` beside
`p[1.0].a := 11` is one extent entry, the later document under the first spelling, and ranges
as one, while `data.test.p[1].a` and `data.test.p[1.0].a` still read their own rule. Both
children are read for the extent; if the later spelling's rule is undefined, the earlier
spelling's document stands.

## Integration

- The leaf registers the design's `extent` hook: `extent(node, ctx)` is the object of a tree
  node's children's documents. A child's rule set is asked through the context's cache,
  which computes the complete and set kinds itself (a `default` answers through the cache
  too); a partial object set asked before its leaf's cache is in place is computed by that
  leaf's own evaluator and cached here, so its children and its key conflict are read as
  that leaf reads them. General ref rules answer through their landed evaluator.
- Refs into `data` are taken over with the evaluation core's `intercept('node', 'Ref', …)`,
  the same mechanism the landed leaves use, and walked over the rule tree segment by
  segment. Intercepts registered later (collections, ref heads, with-documents) still run
  first and delegate here where their own reading does not apply. Every other ref — into
  `input`, a local shadowing `data`, a composite head — goes to the evaluation core
  unchanged, as does a ref that leaves the tree for the base document.
- No `src/core/**` file changes. The walk reuses the evaluation core's base-document and
  value steps (`src/eval/eval/lookup.js`) for the parts that are not virtual documents.

## Known limits

- Where a base document also stands under a node, merging it with the virtual document is
  L020-base-virtual's. This leaf leaves the evaluation core's reading of that case exactly
  as it found it: a variable over such a node ranges over the base document alone, and an
  extent there is the core's merge. Only where no base document stands — none at all, or
  the empty object the base document starts as — does a variable enumerate the virtual
  children. Base data under other paths does not affect a virtual document.
