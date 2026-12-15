# L042-bits: bitwise operations

`bits.and`, `bits.or`, `bits.xor`, `bits.negate`, `bits.lsh` and `bits.rsh`, as OPA v1.23.0
defines them over Go's `big.Int`: two's-complement semantics at unbounded width.

There is no overflow and no precision loss, however wide the operand: `bits.lsh(9223372036854775807,
1)` is `18446744073709551614`, and `bits.negate(42)` is `-43` (negation is bitwise complement, so
`bits.negate(-1)` is `0`). Right shift is arithmetic, keeping the sign: `bits.rsh(-7, 1)` is `-4`,
and shifting past the operand's width gives `0` for a non-negative operand and `-1` for a negative
one.

Every operand must be an integer number — `1.0` and `1e3` are integers, while `7.2` is refused with
the `eval_type_error` `bits.and: operand 1 must be integer number but got floating-point number`
(likewise under each builtin's own name and operand position). A shift count must additionally be
unsigned: a negative count is refused with `bits.lsh: operand 2 must be an unsigned integer number
but got a negative integer`. In non-strict evaluation either error leaves the call undefined.
