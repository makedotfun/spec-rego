# L090-time-rfc3339

`time.parse_rfc3339_ns`, and the exported `civilOf(ns)`.

OPA v1.23.0 is Go's `time.Parse(time.RFC3339, value)` followed by its int64 nanosecond range check
(`time outside of valid range` outside 1677-09-21T00:12:43.145224192Z to 2262-04-11T23:47:16.854775807Z,
both ends inclusive). Go's Parse tries a strict RFC 3339 fast path first and falls back to the generic
layout parser for `2006-01-02T15:04:05Z07:00`; the generic parser is the wider of the two, so it is the
one written here. It takes a one-digit hour, a fractional second after the seconds field with a comma or a
period and any number of digits (truncated to nanoseconds), and a zone offset up to `24:60`. It refuses a
lowercase `t` or `z`, a zone without its colon, and anything after the zone (`: extra text: "..."`).

Errors are Go's ParseError messages letter for letter, under the builtin's name: `cannot parse <rest> as
<layout piece>` for text that does not fit, `: <field> out of range` for a month, hour, minute, second or
zone offset outside its range — checked as the field is read, so `2023-13-99...` fails on the month — and
`: day out of range` at the end for a day the month does not have, leap years included. Non-ASCII and
control characters in the quoted value are Go's `\xNN` byte escapes.

`civilOf(ns)` is the UTC civil time of a bigint nanosecond count: `{year, month, day, hour, minute,
second, nanos, weekday, yday}`, weekday with Sunday as 0 and yday 1 on January 1, over the proleptic
Gregorian calendar. A non-string operand is the catalogue's type error: `rego_type_error` when the
compiler knows the type, `eval_type_error` at evaluation, undefined without `--strict-builtin-errors`.
