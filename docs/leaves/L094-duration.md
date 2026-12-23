# L094-duration: time.parse_duration_ns

OPA v1.23.0's `parseExtendedDuration` over Go's `time.ParseDuration`. Without a `d`, `w` or `y` the
string is Go's alone: optional sign, then number/unit pairs (`ns`, `us`, `µs`, `μs`, `ms`, `s`, `m`,
`h`), a bare signed `0` allowed, fractions read as Go reads them, and the total a signed 64-bit
nanosecond count with overflow refused at every step. With a `d`, `w` or `y`, OPA's durationparser
takes sign and `(digits unit)+` segments and rewrites each extended segment to hours (24, 168, 8760)
through a float64 before Go parses the result; its own refusals read
`time: invalid duration "<original>"`, and a rewritten parse's error keeps its words but names the
original string.

Tests: `test/L094-duration.js` (expected outcomes are OPA v1.23.0's).
