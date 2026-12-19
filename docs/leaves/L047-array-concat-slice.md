# L047-array-concat-slice: array.concat, array.slice

OPA v1.23.0's two array builtins. `array.concat(xs, ys)` is a new array of the two arrays' elements in order.
`array.slice(xs, start, stop)` is the elements from `start` up to but not including `stop`, with both indices
clamped into the array: a negative index counts as `0` (never from the end), an index past the end counts as
the length, and a start at or past the stop is `[]` — so both indices negative, a stop before the start and a
range wholly past the end are all empty, while `array.slice([1, 2, 3, 4, 5], -1, 2)` is `[1, 2]`. Operands
are checked in order and each refusal is an `eval_type_error` in OPA's words: a non-array
(`array.concat: operand 1 must be array but got object`), a non-number index, and an index that is not an
integer number. An index is an integer as `ast.Number.Int` reads one: digits with an optional sign, nothing
after a decimal point but zeros, at most 19 characters after the sign and fitting an int64, so `1.0` and `-0`
are indices while `1e0`, `1.5` and a 20-digit integer are refused as floating-point numbers
(`array.slice: operand 2 must be integer number but got floating-point number`). Strict mode raises these
errors; non-strict mode leaves the call undefined.
