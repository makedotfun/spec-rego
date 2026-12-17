# L019-virtual-docs: Virtual documents

A variable over a path of `data` whose node holds packages ranges over the extent of those
packages, as OPA v1.23.0 does: the variable takes each child package's key in order (functions
are not documents and are skipped), and the reference is handed back to the evaluation core with
that segment bound, so each package is evaluated only as far as the query reads it and a conflict
in a sibling package the query never reaches is not raised. A package whose rules are all
undefined reads as an empty object. A node that also holds base data is left to the core, where
base and virtual documents merge. The `extent` hook gives a package node's whole value, rules
evaluated, for callers that read a node in full. Registered by intercept on references, in front
of the evaluation core.
