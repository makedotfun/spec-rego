# L055-concat-split: concat, split, strings.split_n

`concat(delimiter, collection)` joins an array or set of strings with the delimiter; a set is read in
compare() order. `split(s, separator)` is Go's `strings.Split`: a non-empty delimiter cuts at every
occurrence keeping empty pieces, splitting the empty string gives `[""]`, an empty delimiter cuts after
every code point, and splitting the empty string that way gives `[]`. `strings.split_n(s, separator, n)`
splits the same way, then keeps the first n pieces for a positive n, the last |n| pieces for a negative n,
and none for 0, as OPA v1.23.0's builtins. A wrong operand throws `eval_type_error` naming the operand and
the expected type; an n OPA's IntOperand cannot read (`1e1`, `1.5`, a 20-character or out-of-int64 integer) is
`strings.split_n: operand 3 must be integer number but got floating-point number`. Strict mode raises these,
non-strict mode leaves the call undefined.
