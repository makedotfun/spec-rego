# L048-array-reverse-flatten: Array reverse and flatten

`array.reverse(x)`, as OPA v1.23.0's: the array's elements in the opposite order, the elements themselves
untouched. `array.flatten(x)`: each element that is itself an array is spliced into the result in place,
exactly one level deep — a nested array's own array elements stay nested, and non-array elements pass
through as they are. Anything but an array is refused with OPA's operand error,
`array.reverse: operand 1 must be array but got <type>` (likewise `array.flatten`), which the evaluator
leaves undefined unless strict builtin errors are on. An undefined argument makes the call undefined and
never reaches the builtin.
