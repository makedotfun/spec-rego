# L001-api — The public API

`rego({modules, data, input, query, strict})` answers what `opa eval --format json` answers for OPA v1.23.0:
the result set as its canonical JSON text, or a thrown `RegoError` with OPA's code and message letter for letter.

## Pipeline

1. `parseModule` per module, then `parseQuery` (L003).
2. `compileProgram` (core, with the `modules` stage L004 registers).
3. An empty query is a `rego_compile_error` ("empty query cannot be compiled"), raised after the modules compile.
4. `parseJSON` of `data` and `input` (numbers keep their exact text). Absent data is `{}`; absent input means
   `input` is undefined.
5. `evalBody` over the query (L005) under a fresh `Context`/`Env`, then `resultSet` (L006) over the rows the
   capture rewrite builds.

## The capture rewrite

OPA rewrites a query so each expression's value is captured (`rego.go` `rewriteQueryToCaptureValue`). This leaf
implements it at the result level, not via `eq` calls (the `eq` special is L013's):

- `checkCapture` is true when the body has more than one literal or any term iterates (a comprehension, or a ref
  with a `Var` as a non-head segment — see `src/api/capture.js` `iteration`, which walks the whole body).
- A lone expression with no iteration is read directly via `evaluate`, so its value shows even when `false`.
- Otherwise each expression's value must hold, and a captured `false` drops the row; `buildRow` builds the row
  from the env, omitting `bindings` when nothing is bound and skipping generated names (`_$<n>`, `__local`).

## Strict mode

A builtin error set aside during evaluation is thrown after the query when `strict` is true. With G01 only, no
real builtin runs, so strict changes nothing for a G01 query; the not-implemented stub of another leaf's builtin
throws the same way in both modes.

## Files

- `src/index.js` — `rego`, `RegoError`.
- `src/api/capture.js` — `iteration`, `isEqAssign`, `callHasOutput`, `expressionValue`, `buildRow`.
- `src/modules.js` — already complete in the seed (imports every module once); no change.
- `test/L001-api.js`.
