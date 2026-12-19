# L044-sum-product: sum, product

`sum(xs)` and `product(xs)` fold an array's elements in order, and a set's in `compare()` order, starting
from the identity, so `sum([])` is `0` and `product(set())` is `1`, as OPA v1.23.0's aggregates. Each step
is L038-arith's binary operation in its narrowest exact representation: integers stay exact however many
digits they have (`sum([49649733057, 1])` is `49649733058`), and once a fraction enters the fold continues
at big.Float's 64 bits' precision with the result written as FloatToNumber writes it (`sum([1.50])` is
`1.5`, `product([2, 0.5])` is `1`). The operand must be an array or a set of numbers; anything else throws
`eval_type_error` — a non-collection as `sum: operand 1 must be one of {array, set} but got string`, a
non-number element as `sum: operand 1 must be array of numbers but got array containing string` (likewise
for a set, and for `product`). Strict mode raises these errors, non-strict mode leaves the call undefined.
