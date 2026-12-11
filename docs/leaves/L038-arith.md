# L038-arith

Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set
difference, and the text of a result. Registers `plus`, `minus`, `mul`, `div` and `rem`
in `src/builtins/arith.js`, with the 64-bit binary float engine in
`src/builtins/arith/float.js`. Exports `add`, `subtract`, `multiply` and `divide` for
the leaves below.

## Semantics (OPA v1.23.0, topdown/arithmetic.go)

- `plus`, `minus` and `mul` of two integer-valued operands are exact big-integer
  operations at any precision.
- Every other operation — and `div` always — computes in a 64-bit binary float
  (`math/big` precision 64, rounding to nearest even). Operands are read from their
  decimal text exactly as `big.ParseFloat(text, 10, 64, ToNearestEven)` reads them.
- The text of a result: an integer-valued float prints as the shortest decimal that
  reads back as the same float, in plain form; any other float prints in Go's `%g`
  form of its shortest digits (exponent form outside `[1e-4, 1e6)`). A 64-bit float
  can need up to 21 significant decimal digits.
- `minus` on two sets is set difference, by value (`{1.0, 2} - {1}` is `{2}`).
- `rem` is the truncated big-integer remainder: the sign follows the dividend.

## Errors (OPA's words)

- Wrong operand type: `eval_type_error`, `<name>: operand <pos> must be number but got
  <type>`. For `minus`, operand 1 must be `one of {number, set}`; operand 2 must then
  match operand 1's kind (`must be set` / `must be number`).
- Division by zero (including `0.0`): `eval_builtin_error`, `div: divide by zero`.
- Remainder by zero: `rem: modulo by zero`; a non-integer operand:
  `rem: modulo on floating-point number`.

Whether an error stops the query or only leaves the call undefined is the evaluator's
strict-builtin-errors setting, as everywhere.

## Registration

L005-eval answers these five names inside the evaluator (`SIMPLE_BUILTINS`) as a
stopgap; that stopgap leaves set difference undefined and answers wrong operands with
undefined instead of OPA's errors. This module retires the five names from
`SIMPLE_BUILTINS` (the L015-compare precedent), so the evaluator's builtin-table path
calls the functions here. No file outside this leaf's owned paths changes.

## Verification

- Public examples: every L038 case whose needs are landed passes (33/43; the 10
  failures need L019/L020/L021/L036, not yet landed).
- No regression against head `cee8630` over the full public suite with only this
  leaf's files laid over it (0 regressions, 8 gains).
- Targeted fuzz against the OPA oracle: 2,495 cases (arbitrary precision, result
  text, non-terminating division, negative/float remainder, set difference, strict
  and non-strict errors), 0 failures.
- `test/L038-arith.js` covers the same ground in the tree's test form.
