# L093-time-arith: time.add_date, time.diff

`time.add_date(x, years, months, days)` is Go's `Time.AddDate` in UTC: the counts are added to the civil date
of `x` (a time operand as in L092) and the result normalised as Go's `Date` normalises it, so 31 January plus a
month is 3 March, the nonexistent 31 February rolling over. A fractional count is a type error, and a result
outside the int64 nanosecond range is `time outside of valid range`. `time.diff(x, y)` is the
`[years, months, days, hours, minutes, seconds]` between the two civil times, the earlier first whichever way
round they are given, borrowing from the next unit up when a part goes negative — the days borrowed are the
length of the earlier time's month — and nanoseconds take no part. The calendar is shared with L092-time-parts
(the G04 group) in `src/builtins/time-parts/civil.js`.

Tests: `test/L093-time-arith.js` (expected outcomes are OPA v1.23.0's).
