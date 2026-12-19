# L094-duration: time.parse_duration_ns

`time.parse_duration_ns(x)` parses a duration string to an int64 count of nanoseconds as Go's
`time.ParseDuration` does, with OPA's extra units `d` (24h), `w` (7d) and `y` (365d) beside `ns`, `us`,
`µs`/`μs`, `ms`, `s`, `m` and `h`. Pieces are `<decimal><unit>` sequences with an optional sign and
fraction (`.5s` stands); a bare signed `0` needs no unit. The integer part is exact and overflow-checked
against its unit, the fraction is a float64 scaled by the unit and truncated, as Go computes it. An empty
string, a missing or unknown unit, or a result past the int64 range throws `eval_builtin_error` with Go's
message (`time: missing unit in duration "1"` and kin); strict mode raises it, non-strict mode leaves the
call undefined. A non-string operand is `eval_type_error`.
