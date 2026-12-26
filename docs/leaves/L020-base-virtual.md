# L020-base-virtual: base data under packages

A ref into `data` reads the base document and the rules of the same path as one document, as OPA v1.23.0 does.

- **Merging.** A ref that ends above every rule is the base document and the rules' documents merged at every depth.
  Where the two are not both objects the base document's value stands. A package none of whose rules holds is an empty
  object, and a function is no part of the document.
- **Variables.** A variable, or a pattern, in the place of a key takes the base document's keys first and then those only
  the rules have. Each key leads on into both documents. From the first rule on the ref is that rule's leaf's.
- **`system`.** The root document's own key `system` is left out of `data` and of a variable over its keys; a ref that
  names it reads it.
- **Conflicts.** Data at the path of a rule or a function, or a value that is no object right above one, is
  `conflicting rule for data path a/b/p found`. OPA checks this in its rule conflicts stage, and the compiler here never
  sees the data, so `core/compile.js` keeps what a later stage refuses until the data has been checked
  (`beforeEvaluation`, `core/env.js`).

Two gaps lie in files this leaf does not own. `compiler/modules/base.js` checks first, skips functions and rules under a
base array, and takes a numeric key for a data path, so when several rules conflict the one named may not be OPA's. Under
`with data...`, a ref above the replaced path is merged by `lang/with-docs/data.js`.
