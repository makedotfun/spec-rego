# L090-time-rfc3339: time.parse_rfc3339_ns

`time.parse_rfc3339_ns(s)` is OPA v1.23.0's wrapper over Go's `time.Parse(time.RFC3339Nano, s)`, returning the
instant as exact nanoseconds since the epoch, followed by OPA's check that it fits in an int64: outside
1677-09-21T00:12:43.145224192Z to 2262-04-11T23:47:16.854775807Z the error is `time outside of valid range`
under the builtin's name. So the parser is Go's generic layout parser for `2006-01-02T15:04:05.999999999Z07:00`,
not a strict RFC 3339 reader: the hour may be one digit, the fractional second may start with a comma and carry
more than nine digits (the rest are truncated, not rounded), and a zone offset of `+24:00` or `+00:60` is
accepted — only an offset hour over 24 or minute over 60 is a range error. Everything else is strict: a
four-digit year, two-digit month, day, minute and second, a literal `T`, and `Z` or a signed `hh:mm` offset;
a leap second (`:60`) is a range error.

Errors are Go's `ParseError` text as `eval_builtin_error` (undefined in non-strict evaluation):
`parsing time "<s>" as "2006-01-02T15:04:05.999999999Z07:00": cannot parse "<rest>" as "<elem>"`,
`parsing time "<s>": <field> out of range` for month, day, hour, minute, second and the time zone offset
hour/minute, and `parsing time "<s>": extra text: "<rest>"`, quoted as Go's time package quotes (a non-ASCII or
control character as `\xNN` per UTF-8 byte). A field's range error is raised as soon as the field is read, before
later syntax; the day of the month is validated last, after any extra text. A non-string operand is an
`eval_type_error` in the usual form.

The module also exports `civilOf(ns)` for the sibling time leaves: the UTC civil time of the nanoseconds `ns`
(a bigint) since the epoch as `{year, month, day, hour, minute, second, nanos, weekday, yday}` of plain numbers,
in the proleptic Gregorian calendar. `nanos` is the nanosecond within the second, `weekday` is Go's Weekday
(0 for Sunday to 6 for Saturday) and `yday` is Go's YearDay (1 for January 1).
