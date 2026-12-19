# L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh

The bit builtins work on arbitrary-precision integers, as OPA v1.23.0's `topdown/bits.go` does over Go's
`math/big`: an integer operand in any spelling (`7`, `7.0`, `1e3`) is exact however many digits it has, and the
operations are two's-complement over the infinite sign extension, so `bits.negate(x)` is `-x - 1`,
`bits.and(-1, 255)` is `255`, `bits.rsh(-8, 2)` is `-2`, `bits.rsh(-1, 100)` is `-1`, and a left shift past 64
bits loses nothing (`bits.lsh(9223372036854775807, 1)` is `18446744073709551614`). A non-number operand is
refused with `eval_type_error` (`bits.and: operand 1 must be number but got string`) and a number that is not
an integer as a floating-point number (`bits.and: operand 1 must be integer number but got floating-point
number`). A shift count is read as OPA's IntOperand reads an integer (`3.0` is a count; `1e1` and a 20-digit
integer are refused as floating-point numbers), and a negative count is
`bits.lsh: operand 2 must be an unsigned integer number but got a negative integer`. Operands are checked in
order. Strict mode raises these errors, non-strict mode leaves the call undefined.

A left-shift count so large the result passes the engine's maximum bigint size is an `eval_builtin_error` (`bits.lsh: shift count too large`), never an uncaught crash; shifting 0 by any count is still 0.
