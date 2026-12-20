# L080-units

`units.parse(x)` and `units.parse_bytes(x)` in `src/builtins/units.js`, as OPA v1.23.0
behaves. Both read a resource string: an amount, then a unit suffix. Surrounding double
quotes are stripped (`"100TI"` is 100 tebi), and a space anywhere is
`eval_builtin_error` `<name>: spaces not allowed in resource strings`. The amount is a
decimal number (an optional sign, digits, a point, an exponent; underscores between digits)
or a fraction `a/b`; the first letter starts the unit, except an `e`/`E` that begins an
exponent, so `10e` is ten exa while `1e3K` is a thousand kilo and `1e-2KB` is ten bytes.
No amount (`""`, `"G"`, `"foo"`) is `<name>: no amount provided`, or `no byte amount
provided` for `units.parse_bytes`; an amount that is not a number (`"0.0.0"`, `".5.2"`) is
`<name>: could not parse amount to a number` (likewise with `byte`); an unrecognised suffix
is `<name>: unknown unit: "<unit>"`. A non-string operand is `eval_type_error`
`<name>: operand 1 must be string but got <type>`.

- `units.parse`: the decimal suffixes `m` (milli, 1e-3), `K`, `M`, `G`, `T`, `P`, `E`
  (1e3 to 1e18) and the binary suffixes `Ki`, `Mi`, `Gi`, `Ti`, `Pi`, `Ei` (2^10 to 2^60),
  or no suffix. `m` and `M` are case-sensitive, milli against mega; every other suffix is
  case-insensitive (`100ki`, `100KI`, `100MI` and `100mI` are all binary), and a `b` is not
  part of a suffix here (`100KB` is an unknown unit).
- `units.parse_bytes`: the same decimal and binary suffixes with `m` as mega, an optional
  trailing `b`/`B` on any of them and a bare `b` for one byte, all case-insensitive. The
  result is truncated toward zero to an integer number of bytes: `1.1KB` is 1100, `1.1KiB`
  is 1126, `-1.1KiB` is -1126.

The multiplication is exact: a decimal amount times a decimal or binary suffix is a
terminating decimal, so `500m`, `0.0005K` and `0.0000005M` are each exactly 0.5, `1.1Ki`
is 1126.4, and a long integer amount keeps every digit. An integer result is written with
no decimal places (`units.parse("1G")` marshals as `1000000000`); a non-integer is written
in plain decimal, or in exponent form below 1e-4 or from 1e6 up (`1e-05`,
`1.2345678e+06`). A fraction amount whose result does not terminate (a third of a kilo) is
rounded through L038-arith's division.

A result whose magnitude reaches 2^100000, or falls below 2^-100001, is
`<name>: exponent too large`, however it is spelled: `1e999999`, `1e-999999`, a
40000-digit integer, `10e10000000EiB`. Zero is exempt (`0e999999` is 0), and a long
mantissa whose value stays in range is accepted: `1.000...` with 40000 zeros is 1,
`1e30000` is the 30001-digit integer, and `1e-30000` is `1e-30000`.

Errors are always thrown; loose, the evaluator leaves the call undefined, strict, it
reports the error. Neither name is in the evaluator's `SIMPLE_BUILTINS` stopgap, so
registering the two table entries is the whole wiring.
