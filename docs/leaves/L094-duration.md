# L094-duration: time.parse_duration_ns

`time.parse_duration_ns(string) => number`, the nanoseconds of a duration string.

OPA v1.23.0 (`v1/topdown/time.go`, `parseExtendedDuration`) is Go's `time.ParseDuration` plus the
extended units `d`, `w` and `y`, and the extension is a rewrite, not a second parser:

- A string with no `d`, `w` or `y` anywhere goes to Go's parser as it stands: an optional sign, then
  one or more `<number><unit>` segments (`ns`, `us`, `µs` U+00B5, `μs` U+03BC, `ms`, `s`, `m`, `h`), a
  number being digits with an optional fraction (`.5s` and `5.s` both read, segments repeat in any
  order). The one bare number allowed is `0`, signed or not; `1`, `00` and `0.0` are a missing unit.
  The magnitude accumulates against a 2^63 cap, so `9223372036854775807ns` is the positive maximum and
  `-9223372036854775808ns` the one value past it. A segment's fraction contributes
  `trunc(float64(f) * (float64(unit) / scale))` nanoseconds, with `f` and `scale` stopping at the
  precision Go's `leadingFraction` keeps — `0.999999999999999999999s` rounds up to a whole second.
- A string containing `d`, `w` or `y` must match OPA's `durationparser` grammar whole: an optional
  sign, then segments of `[0-9.]+` and a unit (`ms`, `us`, `µs`, `ns`, or any one lowercase letter).
  Each `d`/`w`/`y` segment is rewritten to hours through a float64 (`d` = 24h, `w` = 168h, `y` = 8760h,
  so a year is 365 days): `strconv.ParseFloat` of its digits, times the coefficient, written back with
  `strconv.FormatFloat(hours, 'f', -1, 64)`. Other segments pass through unchanged and the rewritten
  string goes to Go's parser. So `1.5d` is `36h`, a fractional extended segment keeps only float64
  precision, Greek `μs` stops reading once a `d`/`w`/`y` is present, `1day` and `1.2.3d` never reach
  Go's parser, and an unknown one-letter unit (`1x1d`) is refused only after the rewrite. A
  `ParseFloat` overflow is an error; an underflow to zero is not.
- Errors are `eval_builtin_error` `time.parse_duration_ns: <error>`, undefined without
  `--strict-builtin-errors`. Go's own errors quote with the time package's quote, every non-ASCII or
  control byte as `\xNN`: `time: invalid duration "-"`, `time: missing unit in duration "1.5"`,
  `time: unknown unit "x" in duration "1x"`. On the extended path OPA cuts the rewritten string out of
  Go's message and quotes the original in its place as Go's `%q` quotes it (`strconv.Quote`), and a
  grammar or `ParseFloat` failure is that same `time: invalid duration <original>`.
- A non-string operand is `eval_type_error`
  `time.parse_duration_ns: operand 1 must be string but got <type>`.

Tests: `node --test test/L094-duration.js`. Expected outcomes and messages follow OPA v1.23.0's source
(`v1/topdown/time.go`, `v1/topdown/durationparser/duration.peg`) and Go's `time.ParseDuration`.
