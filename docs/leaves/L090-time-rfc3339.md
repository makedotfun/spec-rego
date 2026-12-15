# L090-time-rfc3339

Implements `time.parse_rfc3339_ns` and exports `civilOf(ns)` for the later time leaves.

- Mirrors Go's `time.Parse(time.RFC3339, value)` as OPA calls it: the strict shape, plus the generic
  layout parser's leniencies (a one-digit hour, a comma before the fraction, zone offsets of `+24:00`
  and `+23:60`) and its `ParseError` messages letter for letter.
- The result is nanoseconds since the epoch; instants outside the int64 window
  (1677-09-21T00:12:43.145224192Z to 2262-04-11T23:47:16.854775807Z) fail with
  `time outside of valid range`.
- `civilOf(ns)` returns the UTC `{year, month, day, hour, minute, second, nanos, weekday, yday}`
  of a bigint nanosecond count, weekday Sunday-first as in Go.
- Calendar arithmetic is exact integer math; no `Date`.
