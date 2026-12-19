# L039-rounding: abs, ceil, floor, round

The four unary arithmetic builtins, as OPA v1.23.0's `topdown/arithmetic.go` computes them in the narrowest
exact representation (the same rule L038-arith applies to the binary operators): an integer value — a plain
integer literal, or a fraction or exponent form of one such as `2.0` or `1e3` — is a big integer and stays
exact however many digits it has, and any other operand is a big.Float of 64 bits' precision, rounded to
nearest even as it is read. `abs` drops the sign and writes a non-integer result as FloatToNumber does
(`abs(-1.50)` is `1.5`). `ceil` and `floor` truncate toward zero and step one further only when the float
still has a fraction on the side away from zero, so `ceil(-0.5)` is `0` and `floor(-0.5)` is `-1`; because
the operand is read at 64 bits first, a fraction within half an ulp below an integer is already that integer
and floors to it. `round` is half away from zero: half is added to a positive operand and subtracted from a
negative one at 64-bit precision and the sum truncated toward zero, so `round(2.5)` is `3`, `round(-2.5)` is
`-3` and `round(-0.4)` is `0`. A non-number operand throws `eval_type_error`
(`<name>: operand 1 must be number but got <type>`); strict mode raises it, non-strict mode leaves the call
undefined.
