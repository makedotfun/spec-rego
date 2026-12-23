# L080-units: units.parse, units.parse_bytes

`units.parse(x)` and `units.parse_bytes(x)` in `src/builtins/units.js` (with the
amount's decimal and Go `big.Float` reading in `src/builtins/units/float.js`), as OPA
v1.23.0's `builtinUnits` (v1/topdown/parse_units.go) and `builtinNumBytes`
(v1/topdown/parse_bytes.go) behave. The two share `extractNumAndUnit`.

- Both take a string operand; anything else is `eval_type_error`
  `<name>: operand 1 must be string but got <type>`. Every `"` character is deleted,
  and then a string holding a space (only `' '`, not a tab) is `eval_builtin_error`
  `<name>: spaces not allowed in resource strings`. The amount is the longest leading
  run of digits, `.`, `e`/`E`, `+` and `-`, except that an `e`/`E` not followed by a
  digit or a sign starts the unit, so `5E` is 5 exa and `5e+K` has amount `5e+`. An
  exponent of more than 6 digits, leading zeros counted, is
  `<name>: exponent too large`, before any unit or amount check. The amount's
  magnitude is bounded as `ast.NumberInRange` bounds it: read as a 64-bit-precision
  `big.Float`, its MantExp exponent must lie in [-100000, 100000], so `1e30000` and
  `1e-30000` pass while `1e999999` and a 40001-digit integer do not; a zero amount
  always passes, and an amount that is not a number is left for the checks below. No
  amount at all (`""`, `"GB"`, `"foo"`) is `<name>: no amount provided`
  (parse_bytes: `no byte amount provided`). The unit is checked before the amount is
  read as a number, so `0.0.0x` is an unrecognized unit while `0.0.0` is
  `<name>: could not parse amount to a number` (parse_bytes: `could not parse byte
  amount to a number`). A valid amount is Go's `big.Rat`/`big.Float` decimal grammar:
  an optional sign, digits with an optional point (`.5` and `5.` pass, `.` does not),
  and an optional exponent.
- `units.parse` keeps the unit's first letter's case and lower-cases the rest, so `m`
  (milli) and `M` (mega) differ while `KI`, `kI` and `Ki` are all kibi. Its units are
  `""`, `m`, `k`/`K`, `ki`/`Ki`, `M`, `mi`/`Mi`, `g`/`G`, `gi`/`Gi`, `t`/`T`,
  `ti`/`Ti`, `p`/`P`, `pi`/`Pi`, `e`/`E` and `ei`/`Ei`: decimal steps of 1000,
  binary steps of 1024, and no `b` or `kb`. An unknown one is
  `units.parse: unit <unit> not recognized`, with the unit as normalized. The product
  is exact rational arithmetic (`big.Rat`), except that milli is the float64 nearest
  0.001 taken exactly, 1152921504606847/1152921504606846976. An integer result is
  written plainly (`1G` is `1000000000`, `-0K` is `0`); any other result is
  `big.Rat`'s `FloatString(10)`: exactly ten digits after the point, the last rounded
  half away from zero (`500m` is `0.5000000000`, `1.1Ki` is `1126.4000000000`, a tiny
  negative amount is `-0.0000000000`).
- `units.parse_bytes` lower-cases the whole string first (Go's `strings.ToLower`, so
  the Kelvin sign becomes `k`), and its units are `""`, `k`/`kb`, `ki`/`kib`, `m`/`mb`,
  `mi`/`mib`, `g`/`gb`, `gi`/`gib`, `t`/`tb`, `ti`/`tib`, `p`/`pb`, `pi`/`pib`,
  `e`/`eb` and `ei`/`eib`. An unknown one is
  `units.parse_bytes: byte unit <unit> not recognized`. The amount is read as a
  `big.Float` of 64 bits of precision, multiplied by the unit at the same precision
  (rounded again), and truncated toward zero to an integer (`1.1KiB` is `1126`,
  `-2.5` is `-2`, `-0.5` is `0`). The amount reading follows Go's `SetString` path,
  including its rounded power of five when the written exponent less the fraction
  digit count passes 27 in magnitude, so a halfway amount spelled with enough
  fraction digits can round the other way from the same amount spelled plainly.

Errors are always thrown; loose, the evaluator leaves the call undefined, strict, it
reports the error.

Tests: `node --test test/L080-units.js`. Expected outcomes and messages follow OPA
v1.23.0's source (v1/topdown).
