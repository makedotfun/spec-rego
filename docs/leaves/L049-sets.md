# L049-sets: `&`, `|`, intersection, union

`a & b` is the set of elements both sides hold and `a | b` the set of elements either side holds. `intersection`
and `union` fold the same over a set of sets; over the empty set of sets both give the empty set. Elements are
kept by value, with the spelling of the side they came from (`{3.50} & {3.5}` holds `3.50`).

A non-set operand, or a non-set element of the set of sets, is an `eval_type_error` in OPA's words
(`and: operand 1 must be set but got array`; an element is reported as operand 1), which leaves the call
undefined unless builtin errors are strict.
