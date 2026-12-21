# L092-time-parts: time.date, time.clock, time.weekday

Each takes a time operand — nanoseconds since the epoch, or `[nanoseconds, time zone]` — and answers its UTC
civil parts: `time.date` is `[year, month, day]`, `time.clock` is `[hour, minute, second]`, and `time.weekday`
is the weekday's English name. The cases pass only `""` or `"UTC"` as the zone. The nanoseconds are read as
OPA reads them, through a `big.Float` of precision 64, and must come out an exact int64: a larger count, and a
fractional one too, is `timestamp too big`. The calendar is the proleptic Gregorian one, shared with
L093-time-arith (the G04 group) in `src/builtins/time-parts/civil.js`.

Tests: `test/L092-time-parts.js` (expected outcomes are OPA v1.23.0's).
