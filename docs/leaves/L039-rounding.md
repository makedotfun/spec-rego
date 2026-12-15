# L039-rounding

`abs`, `ceil`, `floor` and `round` are OPA's arity-1 arithmetic: the operand is read as a
float64 and the answer is `ast.FloatNumber` of Go's `math.Abs`, `math.Ceil`, `math.Floor` or
`math.Round`. `round` is half away from zero (`round(2.5)` is 3, `round(-2.5)` is -3), not
JavaScript's half up, and the largest double below 0.5 rounds to 0.

Judgement calls, where the examples do not reach:

- These compute in doubles, not on the exact decimal text, as DESIGN.md's floating-point note
  anticipates for `round` of a huge number: `abs(-9007199254740993)` is 9007199254740992,
  `ceil(1.0000000000000001)` is 1, and `abs(-1.23456789012345678)` is 1.2345678901234567.
- The result text is Go's `strconv.FormatFloat(f, 'f', -1, 64)`: shortest round-trip digits,
  never an exponent, so `round(1e21)` is 1000000000000000000000 and `abs(-1e-7)` is 0.0000001.
- Signed zero follows Go math: `ceil(-0.5)`, `round(-0.4)`, `ceil(-0)` and `floor(-0)` are
  `-0`; `floor(0.5)` and `abs(-0)` are `0`.
- A value past float64 range (1e400) is refused as the builtin error
  `<name>: number too large`, an `eval_builtin_error`: undefined when not strict, thrown when
  strict. The exact wording is reconstructed; the examples do not cover it.
- A non-number operand is `<name>: operand 1 must be number but got <type>`, an
  `eval_type_error`. A statically wrong operand or arity is the type checker's
  `rego_type_error`, as for every builtin.
