# L047-array-concat-slice: array.concat, array.slice

The two array builtins, as OPA v1.23.0 defines them.

`array.concat(a, b)` is the elements of `a` followed by the elements of `b`. Elements stand as they
are: a nested array, object or set is one element of the result, never flattened or merged, and
duplicates are kept, so `array.concat([[1], 1], [1])` is `[[1], 1, 1]`. Either side may be empty.

`array.slice(a, start, stop)` is the part of `a` from `start` (inclusive) to `stop` (exclusive), so
`array.slice([1, 2, 3, 4, 5], 1, 3)` is `[2, 3]`. The indices do not count from the end, as they do
in some languages: a negative `start` is clamped to 0 and a `stop` past the end is clamped to
`count(a)`, so `array.slice([1, 2, 3, 4, 5], -1, 2)` is `[1, 2]` and
`array.slice([1, 2, 3], 1, 1000)` is `[2, 3]`. When `start >= stop` the result is `[]` — both
indices negative (`array.slice([1, 2, 3, 4, 5], -4, -1)`), `start` past the end
(`array.slice([1, 2, 3], 1000, 2000)`), and an empty range in the middle all included.

An index must be an integer number. `1.0`, `2.000` and `1e2` are integers and `-0` is 0, while a
fractional index is refused: `array.slice: operand 2 must be integer number but got floating-point
number`. A non-number index is refused in the same words, with its type named (`... but got string`).
An integer outside the range of a Go `int` does not convert to an index either and is refused in the
floating-point words, however far past the array it would have clamped; the ends of that range,
`-9223372036854775808` and `9223372036854775807`, convert and clamp like any other index.

Both operands of `array.concat`, and the first of `array.slice`, must be arrays. A wrong type is the
`eval_type_error` `<name>: operand <n> must be array but got <type>` — for example
`array.concat: operand 1 must be array but got object` — operands are checked in order, and in
non-strict evaluation the call is simply undefined.
