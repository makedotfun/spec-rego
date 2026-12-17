# L044-sum-product: sum, product

`sum(collection)` and `product(collection)` over an array or a set of numbers, as OPA
v1.23.0's aggregates: an array folds in element order and a set in its iteration (compare)
order, starting from the identity — `0` for `sum`, `1` for `product` — so `sum([])` and
`sum(set())` are `0` and `product([])` and `product(set())` are `1`. Each step is L038-arith's
`add` / `multiply`, the arithmetic of `plus` and `mul`: exact for integers of any size
(`sum([49649733057, 1])` is `49649733058`), a 64-bit big.Float otherwise, with that
arithmetic's result text. Duplicates count as the collection holds them: an array's repeats
each count, a set's equal elements are one (`sum({1, 1.0, 2})` is `3`).

Anything but an array or a set is `eval_type_error`
`sum: operand 1 must be one of {array, set} but got <type>` (likewise `product`), and the
first non-number element met is `sum: operand 1 must be array of numbers but got array
containing <type>` (or `set of numbers … set containing <type>`). As with every builtin the
error leaves the call undefined unless the query is strict. A statically mistyped call such
as `sum(["a"])` is refused earlier by the type checker (L035).
