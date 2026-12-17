# L052-object-union: The recursive object merge

`object.union(a, b)` and `object.union_n(xs)`, as OPA v1.23.0: an asymmetric
recursive merge. A key on only one side stands as it is; a key on both sides whose
values are both objects merges those values the same way, however deep; any other
conflict is won by the right-hand value whole, so arrays and sets are replaced,
never merged. Keys may be any value, match by value (`1` and `1.0` are one key) and
keep the left key's spelling. `object.union_n` folds the merge over an array of
objects from left to right, so a later object wins over an earlier one, and an empty
array gives the empty object. A wrong operand type is an `eval_type_error` in OPA's
words (`object.union: operand 1 must be object but got array`,
`object.union_n: operand 1 must be array of objects but got array containing
string`): operand 1 before operand 2, and the elements of `object.union_n`'s array
in array order. Strictness is the evaluator's, as for every builtin.
