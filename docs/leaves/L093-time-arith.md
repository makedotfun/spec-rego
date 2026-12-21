# L093-time-arith

`time.add_date` and `time.diff`, in `src/builtins/time-arith.js`, over L090's `civilOf` and
L092-time-parts' `timestampOf` (the G04-calendar group lands whole).

`time.add_date(ns, years, months, days)` is Go's `Time.AddDate` in UTC: the counts are added to the civil
date and normalised as Go's `Date` normalises, so 31 January plus one month is 3 March in a common year
(the normalised 31 February) and 29 February plus one year is 1 March; the time of day and the
nanoseconds within the second stand. The counts must be integer numbers (`1.0` is one; `1.5` is the
`eval_type_error` `operand <pos> must be integer number but got floating-point number`). The arithmetic
is exact BigInt, and an answer past either int64-nanosecond end is the `eval_builtin_error`
`time outside of valid range`; a starting `ns` outside int64 is `timestamp too big`, as in L092.

`time.diff(a, b)` takes two time operands (a number, or `[number, ""]` / `[number, "UTC"]`) and answers
`[years, months, days, hours, minutes, seconds]`: the later instant's civil parts minus the earlier's, so
operand order does not matter, with each negative part borrowed from the next larger one and days
borrowing the length of the earlier instant's month. It is a civil subtraction, not an elapsed-time
division: nanoseconds within the second take no part.

Known risk, outside what the design's cases exercise: a count outside int64 is refused with the same
integer-operand message as a fractional count, and counts are exact where Go's `int` arithmetic in
`AddDate` would overflow (a count near the int64 ends); both wordings and that corner are unchecked
against OPA itself. The time-zone limits of L092 apply to `diff`'s operands too.
