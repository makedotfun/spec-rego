# L020-base-virtual

Implemented the `merge` hook in `src/eval/base-virtual.js`: base data and virtual documents meet at the nodes above
rules (the root, packages, and ground multi-segment heads' prefixes), where the document is the deep merge of the
base object and the virtual extent, key by key at every depth. A defined rule stands alone (base data at a rule's
own path is the compile-time conflicting-rule error), a function leaves any base value at its name standing, an
empty package over a base value is that value, and a package with defined documents over a non-object base value is
its own extent.

The evaluation core's reduced walk merged only shallowly and iterated only the base side of a merged node, so the
leaf also stands in front of data refs while they run through such nodes (`intercept` from `src/core/eval.js`): a
ref ending there answers the merged document, a variable segment iterates the union of base and virtual keys in
compare() order with each child's document worked out only when its key is reached, and ground segments descend
into the child they name. Refs reaching a rule set or a purely base subtree, and refs under a `with` data
replacement, are handed back untouched.

- Public examples: L020 2/2 before and after. Across all 2,172 public examples, exactly 6 outputs changed, each
  from failing to matching its expected OPA result (L038-arith ex15, ex16, ex17, ex21, ex25 and L046-sort ex7:
  iteration and extents over base documents nested under packages). No other example changed.
- Repository tests: 309/318 pass with the leaf (11 new tests in `test/L020-base-virtual.js`, all passing), against
  298/307 on the clean head; the same 9 pre-existing failures in both.
- The static gate's tools are not installed in this clone, so the gate itself was not run; the file is 148 lines,
  plain ESM with relative imports only and no banned globals.
- Hidden cases remain unverified. Known neighbouring gaps, both pre-existing and outside this leaf: an imported
  package alias (`import data.a`, then `a`) still reads only the base side, and a composite pattern segment over a
  merged node (`data.a[[k]]`) still yields nothing.
