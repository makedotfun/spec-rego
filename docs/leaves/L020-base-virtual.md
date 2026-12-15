# L020-base-virtual: Virtual over base documents

Base data and rules under one path, merged, as OPA v1.23.0 merges them. The document at a
rule-tree node with no rules of its own is its extent (the object of its child documents,
L019-virtual-docs) merged over the base document at the same path: objects merge key by key,
recursively, so a nested package over a nested base document keeps both sides' keys at every
depth; where the two cannot both stand the virtual side stands, an empty extent (an empty
package, a package of functions only, every rule undefined) leaves the base document as it is,
and a non-object base document under a non-empty extent gives way to the extent. A rule whose
path already holds a base value never reaches the merge: it is the compile-time
`conflicting rule for data path ... found` (L004-modules).

A variable segment over such a node ranges over the merged document's keys, base and virtual
alike, in compare() order, and the ref walks on from each key with the child node and the base
child together, so a base branch keeps the store's lookup (`data.a[k]["1"]` into a base array)
and a virtual branch its rule values. Evaluating the extent for its keys means a conflicting
rule inside a merged package raises by variable as it does whole. A ref that reaches a node
holding rules is handed back to the evaluation below, spelled with the keys already traversed
as constants, so each rule kind's own evaluator answers there; a function node is no document,
so only its base value, if any, shows through it.

Registered as the `merge` hook of DESIGN.md "Rules and documents" and evaluated by intercept in
front of the evaluation core, whose reduced merge only went one level deep and whose variable
segment over a merged or nested-package node ranged over the base document only.
