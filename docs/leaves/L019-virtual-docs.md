# L019-virtual-docs: virtual documents and dynamic dispatch

The `extent` hook (`src/eval/virtual-docs.js`) is the document of a rule-tree node that holds no rules of its
own: the object of every child's document. A child holding rules contributes its rule set's whole value — a
complete rule's value, a partial set, a partial object with its child documents merged in, a ref head's tree —
and a child holding no rules contributes its own extent, so a package with no rules is still `{}` and a nested
package stands in its parent's extent as an object. A function contributes nothing, and neither does a rule set
that is undefined; an empty partial set or object is a value and stands. A conflict among the rules under the
node is the extent's `eval_conflict_error`, as OPA v1.23.0 reports it when the whole document is read, while a
ground ref into one rule or one object key still reads that alone and raises nothing for its siblings. Extents
are worked out once per context; a rule under a node that reads the node's own extent again is recursive.

A ref whose next segment is an unbound variable over such a node walks the extent, binding the variable to each
key in turn: `data.pkg[x]` over a flat package, `data.a[x].p` over nested packages, `data[x]` at the root, and
further variables or ground segments after it walk on in each child's document. That is dynamic dispatch over
the rule tree, in a query, a rule body or a comprehension alike. The ground prefix before the variable may be
computed (`data[input.pkg][x]`): each value it takes names the package dispatched over. Where the base document
also holds content at that node, the merged document is L020-base-virtual's `merge` hook, not this leaf's.

Tests: `test/L019-virtual-docs.js` (expected outcomes are OPA v1.23.0's).
