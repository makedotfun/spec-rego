# L092-time-parts

`time.date`, `time.clock` and `time.weekday`, in `src/builtins/time-parts.js`, with the shared
`timestampOf(name, pos, value)` export that L093-time-arith (the other half of G04-calendar) builds on.

Each takes a time operand: nanoseconds since the epoch as a number, or `[nanoseconds, time zone]`. This
design's cases pass a time zone only as `""` or `"UTC"` (DESIGN.md "Out of scope"), and both mean UTC, so
the answer is the proleptic Gregorian civil time in UTC from L090's `civilOf`: `date` is
`[year, month, day]`, `clock` is `[hour, minute, second]` with the nanoseconds within the second dropped,
and `weekday` is Go's weekday name, Sunday first. The nanoseconds must be an integer in int64 (a
whole-valued float such as `1.0` is one); a fraction or a magnitude past either end is the
`eval_builtin_error` `timestamp too big`.

Known risk, outside what the design's cases exercise: a time zone other than `""`/`"UTC"` is refused with
Go's `time.LoadLocation` message `unknown time zone <name>` instead of being answered from a zone
database, and the exact wording of the operand type errors for a dynamically malformed operand (a
non-number/non-array operand, an array of a length other than 2, a non-number or non-string element) is
written to OPA's usual operand-error pattern but has not been checked against OPA itself.
