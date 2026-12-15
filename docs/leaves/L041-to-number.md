# L041-to-number

`to_number(x)` casts null and false to 0, true to 1, a number to itself, and a string as
Go's `strconv.ParseFloat` reads it (decimal and hexadecimal floating point, a leading sign,
underscores between digits), written back as OPA writes a float64. A string ParseFloat
refuses is an `eval_builtin_error` in Go's words (`invalid syntax`, or `value out of range`
past float64); a string it reads as NaN or an infinity, in any casing, is an
`eval_type_error`, since no Rego number holds those.

`format_int(x, base)` writes the integer part of `x`, truncated towards zero and exact past
64 bits, in base 2, 8, 10 or 16 with lower-case digits; any other base is an
`eval_type_error` naming the four.
