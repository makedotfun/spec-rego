# L038-arith

Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the text of a
result. Owns `src/builtins/arith.js`; registers `plus`, `minus`, `mul`, `div`, `rem`; exports `add(a, b)`,
`subtract(a, b)`, `multiply(a, b)`, `divide(a, b)`.

Semantics follow OPA v1.23.0's `topdown/arithmetic.go` over `math/big`:

- `plus`, `minus` and `mul` are exact decimal arithmetic over the operands' texts. The result's text is the exact
  value in plain decimal notation, trailing zeros trimmed, never an exponent: `1.50 + 1.50` is `3`,
  `0.1 + 0.2` is `0.3`, `1e3 * 1e3` is `1000000`.
- `div` is exact when the quotient's decimal terminates; otherwise the result is the double quotient's shortest
  text (`1 / 3` is `0.3333333333333333`). A zero divisor throws `eval_builtin_error: div: divide by zero`.
- `rem` is over integers only, with the dividend's sign. A non-integer operand throws
  `rem: modulo on floating-point number`; a zero divisor throws `rem: modulo by zero`.
- `minus` over two sets is set difference. Mixing a number and a set is an operand type error naming operand 2's
  wanted type.
- Unary minus arrives as `minus(0, x)`.

The module retires the five names from the evaluator's `SIMPLE_BUILTINS` stopgap (as L015-compare does), so calls
take the builtin-table path with output arguments and strict errors.
