# L019-virtual-docs — virtual documents

A ref that stops above rules reads the node's **extent**: an object of every child's document.
A child holding rules contributes its rule set's value — a function contributes nothing, an
undefined complete rule is absent, an empty partial set or object is present as `[]` or `{}` —
and a child holding no rules contributes its own extent, `{}` for an empty package. The base
document is not part of an extent; merging it under the virtual document is L020-base-virtual's
`merge` hook.

A variable segment over a virtual node ranges over the keys of that node's document, nested
packages included, so `data.a[x].p` binds `x` to each child package of `a` in turn and then
reads `p` under it (dynamic dispatch). The implementation registers the `extent` hook and
intercepts `data` refs whose first unbound segment sits at or below a rule-tree node: it takes
the document at the ground prefix before that segment and walks the rest of the ref into that
value, matching each unbound segment against the keys it ranges over. Ground refs, and refs
whose unbound segment sits in the base document alone, are left to the evaluation core.
