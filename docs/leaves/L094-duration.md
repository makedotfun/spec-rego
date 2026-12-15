# L094-duration

`time.parse_duration_ns` is Go's `time.ParseDuration` with OPA's extended units: a possibly signed
sequence of decimal numbers with optional fractions and unit suffixes `ns`, `us`, `µs`, `μs`, `ms`,
`s`, `m`, `h`, `d` (24h), `w` (7d) and `y` (365d), or a bare signed `0`, answering nanoseconds in an
int64. Errors are Go's, under the builtin's name: `time: invalid duration "<s>"`,
`time: missing unit in duration "<s>"` and `time: unknown unit "<u>" in duration "<s>"`.

Judgement calls, where the examples do not reach:

- The magnitude is capped at the int64 maximum in both directions, as Go's parser caps it, so
  `-9223372036854775808ns` is an invalid duration, not the int64 minimum.
- A fraction is scaled in float64 and truncated, and stops accumulating precision once it would pass
  the int64 maximum, exactly as Go's leadingFraction does; the integer part is likewise capped while
  it is read.
- Quoting in errors is Go time's quote: non-ASCII and control characters as `\xNN` per UTF-8 byte.
