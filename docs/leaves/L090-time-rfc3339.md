# L090-time-rfc3339

Implements `time.parse_rfc3339_ns` matching OPA v1.23.0 (`time.Parse(time.RFC3339, s)` with Go's exact `ParseError` messages and 64-bit signed nanosecond bounds) and exports `civilOf(ns)` for proleptic Gregorian UTC decomposition without `Date`.
