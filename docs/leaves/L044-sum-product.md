# L044-sum-product

`sum` and `product` fold an array or a set of numbers with the arithmetic leaf's `add`/`multiply`,
starting from the identity, so `sum([])` is 0 and `product([])` is 1, integers stay exact at any size,
and a non-integer element moves the fold onto the 64-bit-mantissa float in element order (a set in
compare() order, as OPA iterates it).

Judgement calls, where the examples do not reach:

- A non-collection operand is `sum: operand 1 must be one of {array, set} but got <type>` and a
  non-number element is `sum: operand 1 must be array of numbers but got array containing <type>`
  (likewise `product`, and `set of numbers`), OPA's operand-element wording.
- The identity is folded in rather than starting from the first element, so a lone `-0` sums and
  multiplies to `0`, as OPA's aggregate does.
