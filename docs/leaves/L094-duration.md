# L094-duration: time.parse_duration_ns

OPA's time builtin (topdown/time.go) is Go's `time.ParseDuration`, which reads a signed sequence of decimal numbers, each
with a unit, and answers their sum in nanoseconds as an int64. Go's units are `ns`, `us`, `µs`, `μs`, `ms`, `s`, `m` and
`h`; OPA adds `d` (24 hours), `w` (7 days) and `y` (365 days). A number may carry a fraction, written with a point or a
comma; a fraction is applied at nanosecond precision and truncated, as Go truncates it, so `0.0000000001s` is 0.

The sum is kept in a bigint and must fit an int64. An overflow, a number with no unit, an unknown unit, and a string that
is not a duration at all are errors in Go's words:

- `time: missing unit in duration "1"`;
- `time: unknown unit "x" in duration "1x"`;
- `time: invalid duration "abc"`, and the same words for an overflow.

A builtin error is undefined unless `strict` is set, so `time.parse_duration_ns("1")` binds nothing while a strict
evaluation raises `eval_builtin_error`. `0` and `-0` are the only durations Go reads with no unit.
