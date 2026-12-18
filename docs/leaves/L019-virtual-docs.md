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
intercepts `data` refs with an unbound segment at or below a rule-tree node, walking the tree
segment by segment and matching each unbound segment against the keys it ranges over. Ground
refs are left to the evaluation core.

The walk is lazy and selective, as OPA's topdown evaluation is: it descends child by child and evaluates
only the documents the path touches, so a conflicting or failing sibling rule beside the dispatch target
(`data.a[x].p` where `a.b.q` conflicts) does not raise, a ground key through a partial object stays
insulated from conflicts on other keys even under a variable segment, and a consumer that stops at the
first row does not pay for later children. A prefix segment may be computed and take several values
(`data.a[data.b[x]][y]`); a path through a ref-head set is rewritten with its concrete prefix and handed
back to the intercept chain, so L018's ground-prefix filtering applies there too. The base document rides
along under every node the walk descends to and merges at each such node, as the seed's `mergeDocs` merges
it there (one level: a shared key's virtual document stands whole), so base keys under a child package, an
empty package, a partial object or a complete object value range beside the virtual keys and answer a
dispatch only they can answer; deeper merging is L020-base-virtual's. A non-object base document at a
package node never materialises the extent. Whole documents materialise through the landed rule evaluators
(`src/eval/virtual-docs/documents.js`), never the seed's reduced ones.
