# L090-time-rfc3339

`time.parse_rfc3339_ns(text)` in `src/builtins/time-rfc3339.js`, as OPA v1.23.0's
`builtinTimeParseRFC3339Nanos` (topdown/time.go) behaves, with `civilOf(ns)` exported for the time leaves
below it.

OPA reads the text with Go's `time.Parse` over the RFC 3339 layout `2006-01-02T15:04:05Z07:00` and answers
the instant as nanoseconds since the epoch. That parser is not a strict RFC 3339 reader, and the leaf follows
it rather than the RFC:

- The year, month, day, minute and second are fixed-width digit fields (four digits for the year, two for
  the rest), but the hour may be one or two digits: `2017-06-02T9:00:00Z` reads, `2017-6-02T19:00:00Z` and
  a space or lowercase `t` for the `T` do not.
- A fractional second may follow the seconds although the layout has none, introduced by `.` or `,` and
  truncated, never rounded, to nanoseconds: `.1234567899` is 123456789 ns.
- The zone is `Z` or a signed `HH:MM` offset, subtracted from the civil reading. An offset hour of 24 and
  minute of 60 stand (`+24:60` is 25 hours east); only past them is the offset out of range. Lowercase `z`
  and a missing zone do not read.
- The calendar is proleptic Gregorian, computed in exact integer (bigint) arithmetic: 2000-02-29 reads,
  1900-02-29 is a day out of range. The answer is refused as
  `time.parse_rfc3339_ns: time outside of valid range` (`eval_builtin_error`) outside the int64 nanosecond
  range, whose ends are `1677-09-21T00:12:43.145224192-00:00` and `2262-04-11T23:47:16.854775807-00:00`.
- Every other refusal is Go's `ParseError` wording, prefixed with the builtin's name: a field that does not
  read is `parsing time "<text>" as "2006-01-02T15:04:05Z07:00": cannot parse "<rest>" as "<element>"`; a
  month, hour, minute, second or zone offset out of range is `parsing time "<text>": <field> out of range`,
  raised where it is read (the zone minute's range outranking the hour's, and either outranking a
  neighbouring field that does not read); a tail is `parsing time "<text>": extra text: "<rest>"`. The day
  is checked against its month only after the whole text, tail included, so extra text outranks a bad day.
  Quoting is Go's parser quoting: `"` and `\` are backslash-escaped, and a control or non-ASCII character
  becomes the `\xNN` escapes of its UTF-8 bytes.
- A non-string operand is `time.parse_rfc3339_ns: operand 1 must be string but got <type>`
  (`eval_type_error`). Errors are always thrown; loose, the evaluator leaves the call undefined, strict, it
  reports the error.

`civilOf(ns)` is the inverse reading for the leaves below: of the bigint nanoseconds `ns` since the epoch it
returns `{year, month, day, hour, minute, second, nanos, weekday, yday}` in UTC on the proleptic Gregorian
calendar, month 1-12, weekday 0 for Sunday through 6 for Saturday, yday 1-based, and nanos the nanosecond
within the second. It holds well past the int64 nanosecond range, for any `ns` whose year a JS number names
exactly.
