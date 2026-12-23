# L080-units

units.parse and units.parse_bytes, following OPA v1.23.0's parse_units.go and
parse_bytes.go: the amount is the longest numeric prefix (scientific notation
included, six exponent digits at most, magnitude bounded as ast.NumberInRange
bounds it), the rest the unit, judged before the amount is read. units.parse
is exact rational arithmetic — "m" milli (the float64 0.001 exactly), "M"
mega, "Ki"/"Mi" binary — printed as an integer or with ten digits after the
point. units.parse_bytes lowercases everything, treats "m" as mega with an
optional trailing "b", and computes in big.Float at 64-bit precision,
truncating to an integer. Failures carry the builtin's name twice, as OPA's
own errors do.
