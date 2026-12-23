# L080-units

`units.parse(x)` and `units.parse_bytes(x)` in `src/builtins/units.js`, as OPA v1.23.0's
`builtinUnits` (topdown/parse_units.go) and `builtinNumBytes` (topdown/parse_bytes.go) behave.
Neither is Kubernetes' `resource.Quantity` parser.

- Both remove every double quote from the operand, then refuse any remaining ASCII space
  (`units.parse: spaces not allowed in resource strings`, likewise parse_bytes). The amount is
  the longest numeric prefix: an optional sign, digits and dots, then an exponent only when an
  `e`/`E` is followed by an optional sign and a digit, so `5E` is five exa and `5e+` has the
  unrecognised unit `e+`. No numeric prefix is `no amount provided` (parse) or
  `no byte amount provided` (parse_bytes). The unit is looked up before the amount is read, so
  `0.0.0X` reports `unit X not recognized` while `0.0.0` reports
  `could not parse amount to a number` (`could not parse byte amount to a number` in
  parse_bytes). A non-string operand is `units.parse: operand 1 must be string but got number`
  (`eval_type_error`); every other failure is `eval_builtin_error`, thrown always and left
  undefined or reported by the evaluator as strictness decides.
- `units.parse` keeps the unit's first letter's case and lower-cases the rest: `m` is milli,
  `M` is mega, every other letter is case-insensitive (`100KI` and `100ki` are both kibi), a
  trailing `b` is not recognised (`1KB` has unit `Kb`), and neither are `n` or `u`. It
  multiplies exactly as a rational, with the milli multiplier the float64 nearest 0.001, as
  OPA's `big.Rat.SetFloat64` holds it. An integer result prints as an integer
  (`units.parse("1G")` is `1000000000`); any other prints with exactly ten decimal places,
  rounded half away from zero with trailing zeros kept (`big.Rat.FloatString(10)`), so
  `units.parse("1000m")` is `1.0000000000`, `units.parse("1.1Ki")` is `1126.4000000000` and
  `units.parse("1e-11")` is `0.0000000000`.
- `units.parse_bytes` lower-cases the whole operand first, so `100m` is 100 megabytes there
  against 0.1 in `units.parse`, and the byte suffix is optional (`KB`/`K`, `KiB`/`Ki`; a bare
  `b` is not a unit). It multiplies in a 64-bit `big.Float` (the arithmetic leaf's
  `parseFloat`/`mul`) and truncates toward zero, so `units.parse_bytes("1.1KiB")` is `1126`,
  `units.parse_bytes("-1.1KiB")` is `-1126`, and the big.Float rounding shows in
  `units.parse_bytes("0.001mb")` being `999`, not the exact 1000.
- A result whose decimal order of magnitude passes 30102 in either direction — the bound
  OPA's other number paths keep, a binary exponent of 100000 — is `exponent too large`,
  decided from the amount's digits and exponent before anything is expanded. So `1e30000` and
  `1e-30000` stand, `1e999999`, `1e-999999KB` and a 40000-digit integer are refused, and
  `1.` followed by 40000 zeros is 1.
