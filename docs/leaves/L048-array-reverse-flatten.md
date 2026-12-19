# L048-array-reverse-flatten: array.reverse, array.flatten

`array.reverse(xs)` returns a new array with the elements in reverse order; the frozen operand is never
changed. `array.flatten(xs)` splices each element that is itself an array into the result in place of that
element, exactly one level deep: an array nested inside a spliced array stays an element, and sets and
objects are ordinary elements, never spliced, as OPA v1.23.0's `builtinArrayReverse` and
`builtinArrayFlatten`. A non-array operand throws `eval_type_error`:
`array.reverse: operand 1 must be array but got <type>` (likewise `array.flatten`); strict mode raises it,
non-strict mode leaves the call undefined.
