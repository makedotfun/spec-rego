# L094-duration

`time.parse_duration_ns(s)` in `src/builtins/duration.js`, as OPA v1.23.0's
`parseExtendedDuration` (topdown/time.go) behaves.

- A string with no `d`, `w` or `y` anywhere is Go's `time.ParseDuration` whole: an optional sign,
  components of a decimal number and a unit (`ns`, `us`, `µs`, `μs`, `ms`, `s`, `m`, `h`), the bare
  `0` alone being zero. The count is exact in int64, the fraction going through float64 as Go's
  does; `-9223372036854775808ns` is kept and `9223372036854775808ns` overflows.
- A string holding `d`, `w` or `y` is read by OPA's durationparser grammar (sign, then segments of
  `[0-9.]+` and a unit), each extended segment rewritten to hours (`d` = 24h, `w` = 168h,
  `y` = 8760h, the digits read as a float64 and written with
  `strconv.FormatFloat(hours, 'f', -1, 64)`), and the rewritten string parsed by `ParseDuration`.
  So `1d2h` is 26h and `1.5d` is 36h, while `1.5.2d` and `.d` are refused and `0d0` never parses.
- Errors are Go's words with the original string quoted: `time: invalid duration "<s>"`,
  `time: missing unit in duration "<s>"`, `time: unknown unit "<u>" in duration "<s>"`, reported
  as `eval_builtin_error` under the builtin's name. A non-string operand is `eval_type_error`
  `time.parse_duration_ns: operand 1 must be string but got <type>`.
