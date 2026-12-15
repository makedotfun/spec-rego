# L091-time-layout: time.parse_ns and time.format

`time.parse_ns(layout, value)` is Go's `time.Parse` in UTC, with the layout first resolved through OPA's named
layouts — `ANSIC`, `UnixDate`, `RubyDate`, `RFC822`, `RFC822Z`, `RFC850`, `RFC1123`, `RFC1123Z`, `RFC3339`,
`RFC3339Nano`, `Kitchen`, `Stamp`, `StampMilli`, `StampMicro`, `StampNano` — and any other layout used as
written. `time.format(x)` is Go's `Time.Format` in UTC: a bare nanosecond count renders with `RFC3339Nano`,
`[nanoseconds, layout]` with that layout (named layouts resolved the same way), and
`[nanoseconds, layout, timezone]` in that zone, which in scope is only `"UTC"` or `""`; any other zone name is
`unknown time zone <name>`.

Parsing is Go's generic layout walk, quirks included: literal layout text matches with runs of spaces treated
as one; `Jan` and `Mon` are elements only when no lower-case letter follows; month and weekday names match
case-insensitively and the weekday is otherwise ignored; omitted fields are zero, or one where zero is
impossible (January 1, year 0); a two-digit year is 19NN from 69 and 20NN below it; a fractional second may
follow the seconds even when the layout does not name one, may start with a comma, and is truncated past nine
digits, while a fixed-width fraction (`.000`) requires exactly its width and one of 9s (`.999`) takes any width
or none. A zone abbreviation is UTC for `UTC`, its signed hour for `GMT+3` and the like, and a zero offset for
any other name Go accepts; numeric offsets accept an hour of 24 and a minute or second of 60.

Errors are Go's `ParseError` text under the builtin's name as `eval_builtin_error` (undefined in non-strict
evaluation): `parsing time "<value>" as "<layout>": cannot parse "<rest>" as "<elem>"`,
`parsing time "<value>": <field> out of range`, and `parsing time "<value>": extra text: "<rest>"`, quoted as
Go's time package quotes. A field's range error is raised as soon as the field is read; the day of the month
and the day of the year are validated last. An instant outside the int64 nanosecond range is
`time outside of valid range` from `time.parse_ns`; a `time.format` count that is fractional or outside that
range is `timestamp too big`.
