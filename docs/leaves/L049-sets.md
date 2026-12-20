# L049-sets: Set intersection and union

`&` and `|` over two sets, and `intersection` / `union` over a set of sets, as OPA
v1.23.0's `and`, `or`, `intersection` and `union`: `&` keeps the elements common to
both operands, `|` every element of either, `intersection` the elements common to
every inner set and `union` every element of any inner set. An empty set of sets
gives the empty set for both. Membership is by value (`1` and `1.0` are one element);
of two equal elements the one reached first stands — the left operand's for `&` and
`|`, and for `intersection` / `union` the first inner set in `compare()` order that
holds it, since a set iterates in that order. A non-set operand, or a non-set element
of the set of sets (checked in that iteration order), is an `eval_type_error` in OPA's
words (`and: operand 1 must be set but got number`,
`union: operand 1 must be set of sets but got set containing string`), left operand
first; strictness is the evaluator's, as for every builtin.
