# L019-virtual-docs

Implements virtual documents for `data` references in `src/eval/virtual-docs.js`:

- Registers `defineHook("extent", extentOfNode)` to materialize package extents recursively in `compare()` order while skipping function rules and undefined rule sets.
- Intercepts `Ref` evaluation via `intercept("node", "Ref", ...)` to traverse `data` through both rule-tree nodes and base documents.
- Supports unbound variables across nested packages (`data[x][y]`, `data.pkg[k]`) lazily without eagerly evaluating unrelated sibling branches unless the leaf or package value itself is demanded.
- Supports dynamic key dispatch (`data.a[expr]`) and partial-object rule sets combined with child subpackages.
