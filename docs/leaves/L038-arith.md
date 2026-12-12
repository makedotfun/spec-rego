# L038-arith

Arithmetic builtins `plus`, `minus`, `mul`, `div`, `rem`, and the shared
exports `add`, `subtract`, `multiply`, `divide`.

Semantics follow OPA's `topdown/arithmetic.go` over `math/big`:

- When both operands are integer-valued, `plus`, `minus` and `mul` compute
  exactly with arbitrary-precision integers, so `2.0 + 1e3` is `1002`.
- `div` takes the exact integer path only inside its int32 window (both
  operands in int32 range, non-zero dividend, exact quotient); every other
  division goes through `big.Float`. A zero divisor in any form (`0`, `0.0`,
  `0e5`) is `div: divide by zero`.
- `rem` is the truncated remainder and requires integer-valued operands:
  a floating-point operand is `rem: modulo on floating-point number`, a zero
  divisor is `rem: modulo by zero`. The sign follows the dividend.
- `minus` on two sets is set difference. Mixing a set and a number reports
  operand 2 against operand 1's kind; any other first operand must be one of
  `{number, set}`.
- Non-integer arithmetic reproduces Go `big.Float` at 64-bit precision:
  operands are parsed at precision 64, the operation rounds to nearest even
  at precision 64, and the result prints as `Text('f', -1)` when integral
  and `Text('g', -1)` otherwise, so `0.1 + 0.2` prints `0.3` while
  `1 / 3` prints `0.33333333333333333334`. Signed zero survives the float
  path (`-0 / 5` is `-0`); the integer path has no negative zero.

`src/builtins/arith/float.js` holds the 64-bit float implementation
(rounding, shortest-decimal printing); `src/builtins/arith.js` holds the
integer paths, set difference, operand checks and registration.
