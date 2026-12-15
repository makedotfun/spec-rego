# L019-virtual-docs: Virtual documents

A rule-tree node that holds no rules of its own names its extent: an object of every child's
document, with undefined rules and functions left out and an empty package kept as `{}`. This
leaf registers that extent as the design's `extent` hook and walks a `data` ref through the
tree until a rule set, the base document, or the end of the ref decides it. An unbound variable
above rules — over nested packages, ground multi-key heads, the root, or a node the base
document also reaches — reads the document at that node exactly as a ref stopping there does
(so each rule leaf's value, cache and conflict errors stand), then walks the rest of the ref in
it: the variable binds to each key, and later keys read inside the child it chose. A key known
only at run time is followed through the tree as written, so dynamic dispatch lands where a
ground ref would, and a function named at run time is undefined rather than a value. Plain refs
into rules and into base data are handed back untouched.
