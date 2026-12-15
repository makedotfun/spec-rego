# L080-units

`units.parse` and `units.parse_bytes` of OPA v1.23.0 (`v1/topdown/parse_units.go`, `v1/topdown/parse_bytes.go`).
Both are plain builtins (`src/builtins/units.js`, helpers in `src/builtins/units/`), checked only against OPA's own
answers.

## units.parse

- The string's `"` characters are dropped; a space anywhere is refused. The number and unit are split as OPA's
  `extractNumAndUnit` does: digits, `.`, a single `e`/`E` that must be followed by a digit or a sign and at most six
  exponent digits, and a leading sign belong to the number; the rest is the unit. A number outside `ast.NumberInRange`
  (binary exponent past 1e5) is refused as exponent too large.
- The unit keeps its first letter's case and lowercases the rest, so `m` is milli and `M` mega; all SI and binary
  units (`k`/`K`, `ki`/`Ki`, ... `ei`/`Ei`) are accepted, and `m` is `big.Rat.SetFloat64(0.001)`'s exact value.
- The amount is an exact rational (`big.Rat.SetString`), multiplied by the unit's, and its text is OPA's Number: the
  numerator's digits when the result is an integer, else `FloatString(10)`: ten digits after the point rounded to
  nearest with halves away from zero (a negative value that rounds to zero keeps its sign: `-0.0000000000`).

## units.parse_bytes

- The string is lowercased and its `"` dropped, then split the same way. The units are the decimal and binary byte
  units (`kb`/`k`, `kib`/`ki`, ... `eib`/`ei`); anything else is `byte unit <u> not recognized`.
- The amount is `big.Float.SetString` at 64 bits of mantissa, times the unit's power of two, rounded correctly once
  more, then truncated towards zero to a `big.Int` (Go's `Float.Int`): `1.1KiB` is 1126, `-2.5` is -2, and a number
  with an exponent of 30102 keeps all its digits.

## Errors

Every refusal is an `eval_builtin_error` with OPA's message. OPA's parse helpers already prefix their own name, and
topdown adds it again, so the message is `units.parse: units.parse: no amount provided` and the like. A non-string
operand is OPA's `eval_type_error` (`units.parse: operand 1 must be string but got number`) when it is not known at
compile time.

## Checks run

- 424 hand-picked and 1,900 mutation-fuzzed inputs (`units.parse` and `units.parse_bytes`, strict and not) match
  `opa eval --format json` v1.23.0 exactly, number text included.
- All 146 runnable cases of `examples/L080-units.json` (whose needs have landed) match OPA through `rego()`.
