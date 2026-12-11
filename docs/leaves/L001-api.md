# L001-api — the public API

`src/index.js` exports `rego({modules, data, input, query, strict})`.

The pipeline, in order: parse each module (`parseModule`), parse the query (`parseQuery`), compile the program (`compileProgram`, which runs the landed stages — here only `modules`), read the base data and the input (`parseJSON`, `{}` when no data is given, no input when none is given), then collect the rows and render them (`resultSet`).

One expression alone is evaluated as a term: its value is shown even when it is false, unless a variable in one of its refs fails it, in which case the row is dropped. Several literals are a conjunction, and each expression is re-read under the final bindings (`first`), a call with an output argument showing `true`. In strict mode the first builtin error set aside is thrown after the rows are collected.

`rego` keeps no cross-call state.
