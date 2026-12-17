# L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh

Bitwise operations over arbitrary-precision integers (BigInt), so shifts past int32 and
int64 neither overflow nor lose precision, and negative operands follow two's-complement
semantics (`bits.negate(42)` is -43, `bits.rsh(-8, 2)` is -2). An operand that is a
non-integer number is an eval_type_error "must be integer number but got floating-point
number"; a negative shift count is "must be an unsigned integer number but got a
negative integer", as OPA's.
