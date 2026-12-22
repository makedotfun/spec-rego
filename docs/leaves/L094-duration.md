# L094-duration: time.parse_duration_ns

`time.parse_duration_ns(s)` parses a duration string using Go's `time.ParseDuration` semantics (OPA v1.23.0) and
returns the duration in nanoseconds as a Rego number. A duration is an optional `+`/`-` sign followed by `"0"` or
a sequence of decimal numbers (with optional integer or fractional part, e.g. `.5s`, `1.s`, `1.5h`) each with a unit
suffix (`ns`, `us`, `µs` U+00B5, `μs` U+03BC, `ms`, `s`, `m`, `h`). Sub-nanosecond fractions truncate toward zero,
and totals outside signed 64-bit integer nanosecond range fail with `eval_builtin_error`
(`time.parse_duration_ns: time: invalid duration "..."`). Missing or unknown units and malformed inputs produce
Go's exact `time: ...` error messages wrapped as `eval_builtin_error`; non-string operands fail with
`eval_type_error`.

Tests: `test/L094-duration.js` (expected outcomes are OPA v1.23.0's).
