# L049-sets

`&` (`and`), `|` (`or`), `intersection` and `union`, as OPA v1.23.0 answers them
(`topdown/binary.go`, `topdown/sets.go`).

Every operand is checked with OPA's `builtins.SetOperand`: a non-set operand is an
`eval_type_error`, `<name>: operand <pos> must be set but got <type>`. For `intersection` and
`union` the outer operand is checked first, then each element in the outer set's sorted order;
an element that is not a set reports the same operand-1 form. `intersection(set())` and
`union(set())` are the empty set.

The spelling of an equal value in the result follows OPA's set operations: intersection walks
the smaller set (the left one on a tie) and keeps its terms, union inserts the left set's terms
first, and the folding forms take the inner sets in the outer set's sorted order. So
`{1.0, 2} & {1, 2, 3}` is `{1.0, 2}`.
