# L094-duration: time.parse_duration_ns

OPA v1.23.0's `builtinParseDurationNanos`: Go's `time.ParseDuration` extended with `d`
(24h), `w` (7*24h) and `y` (365*24h). Strings without `d`, `w` or `y` go to Go's parser
unchanged. Strings with any of them are read by OPA's durationparser grammar, extended
segments are rewritten to hours through a float64 (`strconv.ParseFloat`, multiply, then
`strconv.FormatFloat` with `'f'`, -1), and the rewritten string goes to Go's parser; its
error keeps Go's wording with the original string restored.

The total is an int64 of nanoseconds: `-9223372036854775808ns` is the smallest value and
`9223372036854775807ns` the largest. Fractions contribute through a float64, as Go computes
them. Errors are `time: invalid duration`, `time: missing unit in duration` and
`time: unknown unit ... in duration`, quoted as Go quotes them, under the builtin's name.
