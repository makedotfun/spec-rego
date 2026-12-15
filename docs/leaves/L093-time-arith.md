# L093-time-arith: time.add_date, time.diff

`time.add_date(ns, years, months, days)` is Go's `time.Time.AddDate` in UTC. The year and month
counts move the civil month, rolling into years, and then the day of the month plus the day count
overflows into neighbouring months exactly as Go's `time.Date` normalises it: it never clamps.
2023-01-31 plus one month is 2023-03-03, 2023-05-31 plus one month is 2023-07-01, 2024-02-29 plus
or minus one year is 2025-03-01 or 2023-03-01, and subtracting a month from 2023-03-31 gives
2023-03-03 again. The time within the day, nanoseconds included, is preserved exactly; all of the
arithmetic is over big integers, so an int64 of nanoseconds never passes through a double. A
result outside the int64 nanosecond range (1677-09-21 to 2262-04-11) is the `eval_builtin_error`
`time.add_date: time outside of valid range`, undefined in non-strict evaluation.

`time.diff(a, b)` answers `[years, months, days, hours, minutes, seconds]`, OPA's calendar
difference of the two instants, each a bare nanosecond count or `[nanoseconds, timezone]`. The
earlier instant is subtracted from the later, so the parts are the same in either order and never
negative. Borrowing runs seconds from minutes, minutes from hours, hours from days, days from the
length of the earlier instant's month, and months from years: 2023-01-31 to 2023-03-01 is
`[0, 1, 1, 0, 0, 0]`, and 2024-02-29 to 2025-03-01 is `[1, 0, 1, 0, 0, 0]`. Only the whole-second
clock fields take part, so a difference below a second can still answer one second
(`time.diff(900000000, 1100000000)`) or none (`time.diff(1000000000, 1999999999)`).

Judgement calls, where the examples do not reach:

- Every `time.add_date` operand must be an integer number fitting in a Go int64. Whole-valued
  spellings stand (`1.0`, `1e3`, `-0`); a fractional operand, and equally an integer past either
  int64 bound, is the `eval_type_error` `time.add_date: operand <pos> must be integer number but
  got floating-point number` — the examples pin this wording for fractional years and days, and it
  is applied to all four positions, the timestamp included, rather than the `timestamp too big`
  wording the `[nanoseconds, timezone]` builtins use. A count inside int64 but enormous (a million
  years, say) reaches the range check and answers `time outside of valid range`; counts that cancel
  (a million years against minus twelve million months, or 400 years against 146097 days) are
  computed exactly and can land back in range.
- A `time.diff` timestamp must be an integer in the int64 range, whole-valued spellings standing;
  a fractional value or one past either bound is the `eval_builtin_error`
  `time.diff: timestamp too big`, the same words for too small, as in the sibling time leaves.
- DESIGN.md puts time zones other than UTC out of scope: a case passes a zone only as `"UTC"` or
  `""`, and both read as UTC, as Go's `time.LoadLocation` reads them. Any other zone name —
  including real zone names, `"Local"`, and offsets such as `"+05:00"`, none of which this leaf
  resolves — is Go's LoadLocation failure, `time.diff: unknown time zone <name>`, as an
  `eval_builtin_error`. This is the leaf's main known limit: it has no time zone database, by
  design, and a case that did pass a real zone would need one (and `Intl`/`Date` are banned in
  `src/` in any case).
- An operand of the wrong shape is the `eval_type_error` naming its position:
  `time.add_date: operand <pos> must be number but got <type>`, and for `time.diff` an operand
  that is neither a number nor `[number, string]` is
  `time.diff: operand <pos> must be one of {number, array} but got <type>`. A statically wrong
  operand or arity is the type checker's `rego_type_error`, as for every builtin. Operands are
  checked left to right, and within a `time.diff` operand the timestamp before the zone.
- The calendar is self-contained in this leaf rather than shared with the parent
  L090-time-rfc3339's `civilOf`, which has not landed: days before a year are counted with the
  proleptic Gregorian leap rule over big integers, which also carries enormous year and month
  counts to the range check without overflow.
