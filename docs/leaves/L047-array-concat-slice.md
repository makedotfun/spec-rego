# L047-array-concat-slice

Implements the `array.concat` and `array.slice` builtins, following OPA v1.23.0
(`topdown/builtins.go`: `builtinArrayConcat`, `builtinArraySlice`).

## Semantics

- `array.concat(a, b)` returns a new array holding `a`'s elements followed by `b`'s. Both operands must be
  arrays; concatenating with an empty array returns the other array's elements.
- `array.slice(arr, start, stop)` returns the elements of `arr` from `start` up to but not including `stop`.
  Each index is first clamped into `[0, len(arr)]`: a negative index becomes `0` (it never counts from the
  end) and an index past the end becomes `len(arr)`. After clamping, a `stop` at or before `start` yields the
  empty array, not an error. Indices are compared as bigints, so an index far outside the array's range
  clamps instead of overflowing.

Neither builtin mutates its input; results are fresh frozen arrays.

## Errors

A wrong operand type throws `eval_type_error` in OPA's words — `<name>: operand <pos> must be <type> but got
<type>` — which stops the query in strict mode and leaves the call undefined otherwise:

- `array.concat: operand 1 must be array but got object` (likewise operand 2)
- `array.slice: operand 1 must be array but got object`
- A slice index that is not a number: `array.slice: operand 2 must be number but got string`
- A slice index that is a number but not an integer: `array.slice: operand 2 must be int but got number`

## Files

- `src/builtins/array-concat-slice.js` — the two builtin registrations (replaces the stub whole).
- `test/L047-array-concat-slice.js` — concat and slice behaviour, index clamping, and the strict-mode error
  messages above.
- `docs/leaves/L047-array-concat-slice.md` — this note.
Wave 3 cases are posted; this head is submitted for the desk check.
