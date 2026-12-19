# L047-array-concat-slice: array.concat and array.slice

`array.concat` joins two arrays. `array.slice(array, start, stop)` is the elements from `start` up to
`stop`, both indices clamped into the array: negative counts as 0, past the end as the length, and a stop
before the start gives the empty array. A non-array or non-number operand is `eval_type_error` naming the
operand; a non-integer index is refused as `must be int`.
