# L092-time-parts: time.date, time.clock, time.weekday

Each builtin takes an instant as nanoseconds since the epoch, either bare or as
`[nanoseconds, timezone]`, and answers a part of its UTC civil time in the proleptic Gregorian
calendar: `time.date` the `[year, month, day]`, `time.clock` the `[hour, minute, second]` and
`time.weekday` the English weekday name (`"Thursday"` at the epoch). A negative instant belongs
to the day it falls in, so `-1` is 1969-12-31 at 23:59:59, a Wednesday. The int64 bounds are
exact: `-9223372036854775808` is 1677-09-21 at 00:12:43 and `9223372036854775807` is
2262-04-11 at 23:47:16.

Judgement calls, where the examples do not reach:

- The nanoseconds must be an integer number in the int64 range. Whole-valued spellings stand
  (`0.0`, `1e9`, `-0`); a fractional value, or one past either bound, is the
  `eval_builtin_error` `time.date: timestamp too big` (likewise `time.clock`, `time.weekday`,
  and the same words for too small), undefined in non-strict evaluation.
- DESIGN.md puts time zones other than UTC out of scope: a case passes a zone only as `"UTC"`
  or `""`, and both read as UTC, as Go's `time.LoadLocation` reads them. Any other zone name is
  Go's LoadLocation failure, `unknown time zone <name>`, as an `eval_builtin_error` under the
  builtin's name. That includes real zone names, which this leaf does not resolve.
- A bare operand that is neither a number nor an array, and an array that is not
  `[number, string]`, is the `eval_type_error`
  `time.date: operand 1 must be one of {number, array} but got <type>` (likewise the other two):
  undefined when not strict, thrown when strict. A statically wrong operand or arity is the
  type checker's `rego_type_error`, as for every builtin.
- The conversion is self-contained in this leaf rather than shared with the parent
  L090-time-rfc3339's `civilOf`, which has not landed: whole days and the time within the day
  are floor-divided out of the nanoseconds with big integers, then whole years and months are
  walked from 1970, which the int64 range keeps to a few hundred steps.
