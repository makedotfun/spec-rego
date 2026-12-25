# L080-units

`units.parse` and `units.parse_bytes`, OPA v1.23.0's own resource-quantity
parsers (`topdown/parse_units.go`, `topdown/parse_bytes.go`).

- Both remove every `"` from the operand and refuse an ASCII space anywhere:
  `spaces not allowed in resource strings`. `units.parse_bytes` lower-cases
  the whole string; `units.parse` lower-cases only the unit after its first
  letter, so `m` is milli and `M` is mega, while `KI`/`Ki`/`ki` are one unit.
  The amount is the leading run of digits, `.`, `+`, `-`, extended by an
  exponent when `e`/`E` is followed by an optional sign and a digit, so a
  trailing `e`/`E` is the exa unit (`5E` is not 5). Errors, in order: no
  amount (`no amount provided` / `no byte amount provided`), unrecognized
  unit (`unit <unit> not recognized` / `byte unit <unit> not recognized`),
  then an amount that is not a plain decimal float (`could not parse amount
  to a number` / `could not parse byte amount to a number`).
- Units: decimal `k/K`, `M`, `g/G`, `t/T`, `p/P`, `e/E` step by 1000 and
  binary `ki/Ki`, `mi/Mi`, `gi/Gi`, `ti/Ti`, `pi/Pi`, `ei/Ei` by 1024, plus
  `m` milli for `units.parse`. `units.parse_bytes` also accepts a trailing
  `b/B` on any of them (`KB`, `KiB`, `Mi` = `MiB`); a bare `b` is not a unit,
  and there `m` is mega, as in `mb`.
- `units.parse` multiplies in exact rational arithmetic (OPA's `big.Rat`),
  so `500m`, `0.0005K` and `0.0000005M` are each exactly 0.5. Milli's
  multiplier is the float64 nearest 0.001 taken exactly, so `1000m` is
  `1.0000000000`, not `1`. An integer result prints as an integer; any other
  result prints with exactly ten decimal places, rounded half away from
  zero, trailing zeros kept: `1.1Ki` is `1126.4000000000`.
- `units.parse_bytes` computes in a 64-bit `big.Float`: the amount is
  rounded to 64 significant bits, multiplied by the unit, rounded to 64 bits
  again, then truncated toward zero to an integer. Hence `1.1KiB` is `1126`
  by truncation and `0.001mb` is `999`, not `1000`.
- A result whose magnitude, rounded to 64 bits, has a binary exponent
  beyond ±100000 — the bound OPA's other number paths use — is
  `exponent too large`. It is judged on the result, unit included: `1e30000`
  and `1e30000KB` pass, `1e999999`, `1e-999999` and a 40001-digit integer
  fail, a long low-exponent mantissa (`1.000...0`) passes, and zero passes
  at any exponent.
