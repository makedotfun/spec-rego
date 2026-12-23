# L020-base-virtual: virtual over base documents

The `merge` hook (`src/eval/base-virtual.js`) is the document of a rule-tree node with the base
document at that path merged under it: the node's virtual document — L019-virtual-docs' extent —
laid over the base. Where both sides are objects they combine key by key, recursively, so base
siblings survive at every depth (`data.a` over base `{"a":{"b":{"x":10}}}` and `package a.b`
with `p := 1` is `{"b":{"p":1,"x":10}}`). An empty virtual document — an empty package, only
undefined rules, only functions — leaves the base standing, so an empty package over a base
scalar reads as that scalar; any other virtual document stands where the base is not an object.
A rule whose own path holds a base value is already the compile-time conflicting-rule error, so
the sides meet only at packages and at partial-object and ref-head nodes whose keys the base
shares: a partial object's whole document includes the base keys under its path, merged the
same way, and a function contributes nothing, so base data at a function's path stands as it is.

A ref that stops at such a node reads the merged document whole, at the root `data` included. A
ref whose next segment is an unbound variable over such a node enumerates the keys of both sides
once each, in compare order — a base array's keys are its indices, a base scalar has none — and
walks on from each key as the ground ref for that key does: `data.a[k].metadata` over base
`a.b` and `a.c` documents and a virtual `a.d.metadata` binds `k` to `b`, `c` and `d` once each,
the value under `b` being its base and virtual documents merged. That holds in a query, a rule
body and a comprehension alike, and under a computed prefix (`data[input.pkg][k]`). A conflict
among the rules under a merged document is its `eval_conflict_error`, while a ground ref into
one sibling still reads that alone. Refs with no base content under them — a ground segment into
a rule, a variable over a rule's own value, a package over no base document — are left to
L019's dispatch and the evaluation core.

Tests: `test/L020-base-virtual.js` (expected outcomes are OPA v1.23.0's).
