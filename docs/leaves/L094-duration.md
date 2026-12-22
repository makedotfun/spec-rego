# L094-duration: Duration strings

`time.parse_duration_ns(s)` returns an integer count of nanoseconds. A leading `+` or `-`
applies to the entire duration. Only `0` can stand without a unit. Each decimal segment may
use `ns`, `us`, `µs`, `μs`, `ms`, `s`, `m` or `h`. Units can repeat, in any order. As in Go's
`time.ParseDuration`, fractions are scaled in float64 and truncated per segment. Whole
nanoseconds retain their exact signed 64-bit values.

OPA v1.23.0 also accepts `d`, `w` and `y` as 24, 168 and 8760 hours. A string containing
any of these goes through OPA's extended grammar first. For example, `1d2h` becomes
`24h2h`. This grammar accepts the micro sign in `µs` but excludes the Greek mu in `μs`.

A missing or unknown unit, invalid syntax or overflow leaves the call undefined. Strict
builtin errors report `eval_builtin_error` with the original duration. A non-string operand
is a type error (`eval_type_error` at runtime).
