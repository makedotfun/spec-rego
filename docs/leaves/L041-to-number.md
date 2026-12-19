# L041-to-number: to_number, format_int

`to_number(x)` is OPA v1.23.0's cast: a number stands as it is, `true` is 1, and `false` and `null` are 0. A
string is read as Go's `strconv.ParseFloat` reads it at float64 precision — a decimal or hexadecimal float in Go
literal syntax, sign, `.5`, `5.`, underscores between digits and `0x1.8p1` included — so a long digit string
keeps only the digits a float64 keeps, and the answer is written in fixed notation without an exponent
(`to_number("1e21")` is `1000000000000000000000`, `to_number("-0")` is `-0`). The NaN and infinity spellings
ParseFloat accepts, in any case (`nan`, and `inf`/`infinity` with either sign), are refused with
`eval_type_error` (`to_number: operand 1 must be number but got string`); a signed `nan` is no spelling
ParseFloat accepts, and like any other unreadable string it is an `eval_builtin_error`
in ParseFloat's words (`to_number: strconv.ParseFloat: parsing "broken": invalid syntax`), a magnitude past
float64 is the same error ending `value out of range`, and one too small to hold is 0. An array, object or set
operand is an `eval_type_error` naming the four types the cast takes. `format_int(number, base)` writes the
number truncated toward zero in base 2, 8, 10 or 16: an integer value is exact however many digits it has
(`format_int(18446744073709551617, 16)` is `"10000000000000001"`), and any other operand first goes through a
big.Float of 64 bits' precision, as the rounding builtins' operands do. The base is read as OPA's IntOperand
reads an integer (`16.0` is a base, `1.6e1` is refused as a floating-point number), and a base outside the four
is `format_int: operand 2 must be one of {2, 8, 10, 16}`. Strict mode raises these errors, non-strict mode
leaves the call undefined.
