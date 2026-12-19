# L040-numbers-range: numbers.range, numbers.range_step

`numbers.range(a, b)` is the inclusive range of integers from `a` to `b`, ascending when `a <= b` and
descending when `a > b`, so `numbers.range(2, -3)` is `[2, 1, 0, -1, -2, -3]` and `numbers.range(0, 0)` is
`[0]`. `numbers.range_step(a, b, step)` steps by `step` instead of one, in whichever direction the endpoints
dictate, stopping short of `b` when the step does not land on it (`numbers.range_step(2, 5, 2)` is `[2, 4]`).
The step is a magnitude and must be a positive integer: zero or negative throws `eval_builtin_error`
(`numbers.range_step: step must be a positive integer`). Operands are exact big integers in any integer
spelling (`2`, `2.0`, `1e3`), as OPA v1.23.0's `BigIntOperand` reads them, so endpoints and steps past 2^53
keep every digit and each element is written as a plain integer. A non-number operand throws `eval_type_error`
(`numbers.range: operand 1 must be number but got string`), and a non-integer number likewise
(`numbers.range: operand 1 must be integer number but got floating-point number`); strict mode raises these
errors, non-strict mode leaves the call undefined.
