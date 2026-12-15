# L019-virtual-docs

A rule-tree node with no rule set of its own stands for the object of its children's documents. That object is the
node's extent, registered as the `extent` hook: a child's rule value, or its own extent, with a function and an
undefined rule left out, and an empty package answering `{}`.

A data ref holding an unbound variable in a segment is walked over the rule tree in `src/eval/virtual-docs.js`:
ground segments go down the tree with the base document beside them, a variable segment reads the node's document
(its extent with the base document under it merged in) and walks on in it, and a node holding rules answers with
its rule set's value, an object rule set by the one key asked for. So `data.a[k]` over `package a.b` binds `k` to
`"b"`, `data[k].p` dispatches on the package name, and `data.test[k]` iterates a flat package as before. Under a
`with data.… as …` override the core's walk keeps the ref, as the override replaces the rules under its path.
