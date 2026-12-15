# L048-array-reverse-flatten

`array.reverse` answers the elements in the opposite order, as a new array.
`array.flatten` splices each element that is itself an array into the result, one level
only: an array nested inside an element stays whole, a non-array element (a set included)
stands as it is, and elements keep their own values and spellings either way.

Judgement calls, where the examples do not reach:

- Neither call touches its operand; both answer a fresh array, empty for an empty operand.
- A non-array operand is `array.reverse: operand 1 must be array but got <type>` (likewise
  `array.flatten`), an `eval_type_error` in the examples' words: undefined when not strict,
  thrown when strict. A statically wrong operand or arity is the type checker's
  `rego_type_error`, as for every builtin.
