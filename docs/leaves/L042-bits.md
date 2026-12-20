# L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh

OPA's topdown/bits.go over math/big.Int: two's-complement operations on integers of any size, `bits.negate(x)`
is `~x` = `-x-1`, and `bits.rsh` is arithmetic (a negative value settles at -1, a non-negative one at 0).

Operands come through builtins.BigIntOperand:

- a non-number is eval_type_error `<name>: operand <pos> must be integer but got <type>`;
- a number is read by builtins.NumberToInt, i.e. as a big.Float at 64 bits of precision first. `1.0` and `1e3`
  are integers, a fraction the 64-bit reading rounds to an integer is that integer, and an integer needing more
  than 64 mantissa bits is rounded to 64 bits before the operation. Still fractional after that reading:
  `<name>: operand <pos> must be integer number but got floating-point number`;
- a shift count converts the same way, then a negative count is
  `<name>: operand 2 must be an unsigned integer number but got a negative integer`, and the count reaches
  big.Int's Lsh/Rsh as a Go uint (its low 64 bits).

Tests: `node --test test/L042-bits.js`. Expected outcomes and messages follow OPA v1.23.0's source (v1/topdown).
