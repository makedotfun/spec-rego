# L094-duration

`time.parse_duration_ns` of OPA v1.23.0 (`v1/topdown/time.go`, `v1/topdown/durationparser`): Go's `time.ParseDuration`,
extended with `d`, `w` and `y` segments. Plain builtins in `src/builtins/duration.js` and
`src/builtins/duration/` (`go-duration.js` is Go's parser, `quote.js` the two quotings of its errors).

## The two paths (OPA's parseExtendedDuration)

- **No `d`, `w` or `y` anywhere** — the string goes to Go's `time.ParseDuration` as it is: a sign, then segments of
  decimal digits with a fraction and a unit of `ns`, `us`, `µs`, `μs`, `ms`, `s`, `m`, `h`. The integer part is a
  uint64 that may not pass 1<<63; the fraction is uint64 digits and a float64 scale; it adds
  `uint64(float64(f) * (float64(unit) / scale))`; the sum may reach 1<<63 and only a negative duration keeps it
  (`-9223372036854775808ns`); `0`, `-0` and `+0` are zero.
- **Contains `d`, `w` or `y`** — OPA's durationparser grammar reads a sign and one or more `[0-9.]+` + unit (`ms`,
  `us`, `µs`, `ns`, or one lowercase ASCII letter). Each `d`/`w`/`y` segment is rewritten to `hours + "h"`, the hours
  being `float64(digits) * {24, 168, 8760}` written as Go's shortest `FormatFloat('f', -1, 64)` text; other segments
  are kept as written. Go's `time.ParseDuration` then parses the rewritten string. Its refusal is cut at its last
  space and reworded `fmt.Errorf("%s %q", msg, original)`.

The answer is the int64 nanoseconds as a Rego number.

## Error text

Two quotings appear, and both are reproduced to the character:

- Go's `time.ParseDuration` errors quote with the time package's own `quote`: printable ASCII as itself, `"` and `\`
  backslashed, every byte of a control character or non-ASCII rune as `\xNN`. So on this path `1s\n` reads
  `time: invalid duration "1s\x0a"` and a `µ` is `\xc2\xb5`.
- A refusal of the extended path is reworded with `fmt`'s `%q` (`strconv.Quote`): printable Unicode kept, `\n`, `\t`
  named, other non-printables as `\xNN` / `\uNNNN`.

OPA wraps the message as `time.parse_duration_ns: time: ...`; a non-string operand is an `eval_type_error`.

## Checks run

- 234 hand-picked and 2,500 generated/fuzzed inputs (strict and not) match `opa eval --format json` v1.23.0 exactly,
  including the error messages.
- All runnable cases of `examples/L094-duration.json` match OPA through `rego()`.
