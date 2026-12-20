# L080-units

`units.parse` and `units.parse_bytes`, following OPA v1.23.0's `topdown/parse_units.go` and
`topdown/parse_bytes.go`.

Both builtins remove every double-quote character, refuse a space anywhere in the string, and split the input
with OPA's `extractNumAndUnit` scanner: digits, a point, exponent markers with their signs (at most six exponent
digits), and stray signs belong to the amount; anything else starts the unit. An amount whose binary exponent
passes `ast.NumberInRange`'s bound of 100000 is refused as `exponent too large` before any expansion. The unit
is checked before the amount is parsed, so an unrecognized unit is reported even for a malformed amount.

`units.parse` keeps the first letter of the unit as written (so `m` is milli and `M` is mega) and lowercases the
rest. The amount is multiplied as an exact rational; the milli factor is the exact value of Go's float64 `0.001`,
as `big.Rat.SetFloat64` reads it. An integer result prints as an integer, any other result as
`big.Rat.FloatString(10)`.

`units.parse_bytes` lowercases the whole string, reads the amount as a 64-bit-precision `big.Float` (rounded to
nearest even), multiplies by the byte factor at that precision, and truncates toward zero to an integer.
