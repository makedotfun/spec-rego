# L038-arith: Arithmetic: `+ - * / %` and unary minus

Weight 5, layer `builtins`, wave 2. Parents L015-compare and L014-collections
(both landed). Owns `src/builtins/arith.js`, `test/L038-arith.js`, this file.

## What it does

Implements the five arithmetic builtins `plus`, `minus`, `mul`, `div`, `rem`,
and the unary minus that the parser lowers to `minus(0, x)`. It also exports
the four shared number operations `add`, `subtract`, `multiply`, `divide`
for the leaves below it (L039, L040, L041, L044, L061 and the rest of the
`builtins` layer).

The evaluator's stopgap for these names (in `src/eval/eval/builtins.js`) is
removed for all five names, so calls go through the builtin table instead.

## Semantics

Numbers are arbitrary-precision decimal texts. OPA's arithmetic works on
three levels, and this leaf follows them:

- **Exact integers.** When both operands of `+`, `-`, `*` are integers of
  any size, the result is the exact integer: `123456789123456789 *
  987654321987654321` is `121932631356500531347203169112635269`.
- **64-bit float.** Whenever an operand is not an integer, the operation
  runs on a 64-bit-precision float (see below): `0.1 + 0.2` is `0.3`,
  `1.1 + 2.2` is `3.3000000000000000002`, `0.3 - 0.1 - 0.2` is
  `1.3552527156068805425e-20`.
- **Division has no exact path.** Only small integers that divide evenly
  stay integers: both operands must be integers inside the int32 window
  and the dividend must be non-zero and divisible by the divisor.
  Everything else is a float division, so `246913578246913578246913578 / 2`
  is `123456789123456789120000000`, not the exact quotient, and `1 / 3` is
  `0.33333333333333333334`.
- **Remainder needs integers.** `rem` is the truncated remainder, its sign
  following the dividend: `rem(-5, 3)` is `-2`, `rem(5, -3)` is `2`.
  `5.0 % 2.0` is `1` and `1e100 % 7` is `4`, because `5.0`, `2.0` and
  `1e100` are integers; `1e100` is an integer because its value is one.
- **Set difference.** `minus` on two sets is their difference:
  `{1, 2, 3} - {2}` is `{1, 3}`, and an empty difference is the empty set.
- **Unary minus.** `-` before a number folds into the literal; `-` before a
  name or ref is the call `minus(0, <ref>)` (done by the parser, not here).

## The float model

The float is implemented from scratch on `BigInt`: a value is a sign, a
64-bit significand and a binary exponent, rounded half-to-even to 64
significand bits after every operation. Parsing, adding, subtracting,
multiplying and dividing all round the exact rational result once, so
there is no double rounding. A zero keeps its sign from the operand text,
so `0 / -5` and `0.5 * -0.0` print as `-0`, while an exact zero prints as
`0`.

A computed number prints as the shortest decimal that parses back to the
same float. Integral floats print in fixed notation (`1e30 / 3` is
`333333333333333333340000000000`); other floats print in `g` notation,
with an exponent exactly when the decimal exponent is below -4 or at
least 6, written with a sign and at least two digits
(`1e7 / 3` is `3.3333333333333333333e+06`, `1e-4 / 3` is
`3.3333333333333333333e-05`).

## Errors

All messages are OPA's, verified against OPA v1.23.0:

| case | code | message |
|---|---|---|
| `div` by zero, any form (`0`, `0.0`, `0e5`, `-0`) | `eval_builtin_error` | `div: divide by zero` |
| `rem` with a non-integer operand (checked before the zero check) | `eval_builtin_error` | `rem: modulo on floating-point number` |
| `rem` by zero, integer operands | `eval_builtin_error` | `rem: modulo by zero` |
| wrong-typed operand, types known only at run time | `eval_type_error` | `<name>: operand N must be number but got <type>` |
| `minus` first operand neither number nor set | `eval_type_error` | `minus: operand 1 must be one of {number, set} but got <type>` |
| `minus` on a set and a number | `eval_type_error` | `minus: operand 2 must be set but got number` |
| `minus` on a set and a non-number non-set | `eval_type_error` | `minus: operand 2 must be number but got <type>` |

In non-strict mode a builtin error leaves the query undefined, as usual.
Wrong-typed *literals* are caught earlier by the house's compile-time
check (`rego_type_error`, `<name>: invalid argument(s)`), as in OPA; that
check is not this leaf's — it covers string literals but not yet
array/boolean/null literals, a pre-existing gap.

## Verification

- `node --test test/L038-arith.js`: 12/12. `node --test test/*.js`: 39/39.
- `node tools/run.mjs --cases examples`: 2172 cases, 8 records changed
  against the head baseline, all L038, 0 regressions. The 8 all move
  towards OPA: ex7/ex8 get the right `rem` messages, ex13/ex14 produce
  the expected `minus` type errors, ex38–ex41 now return results.
- Of the 43 public L038 examples, 32 match their `expect` blocks. The
  other 11 fail identically before and after this leaf: they need leaves
  that are not landed yet (ex10: L021-not; ex15–ex17, ex21, ex24, ex25:
  L019-virtual-docs/L020-base-virtual; ex34–ex35: L008-default/L016-imports/
  L021-not; ex42–ex43: L036-interpolation).
- Differential test against OPA v1.23.0 (`opa eval`, raw JSON text, both
  strict and non-strict): 311/313 automated queries match (164 hand-picked
  edge cases plus seeded random cases); the other 2 are module cases the
  driver did not pass to OPA, verified by hand instead — 313/313 in total,
  values and first errors alike. The same model was first prototyped in
  Python and validated 164/164 plus 400/400 random cases before the port.
