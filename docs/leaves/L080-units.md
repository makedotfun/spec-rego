# L080-units: units.parse, units.parse_bytes

OPA's units builtins (topdown/units.go). `units.parse` reads a decimal amount with an SI suffix and multiplies it:
`""` 1, `m` 1e-3, `K` 1e3, `M` 1e6, `G` 1e9, `T` 1e12, `P` 1e15, `E` 1e18, the suffix as written. `units.parse_bytes`
reads an amount with an optional byte suffix, the suffix folded to lower case: `b`, `kb`, `mb`, `gb`, `tb`, `pb`, `eb`
in powers of 1000 and `kib`, `mib`, `gib`, `tib`, `pib`, `eib` in powers of 1024, and a bare number as itself.

Both refuse the same four ways, in this order, in OPA's words:

- a space anywhere in the string: `spaces not allowed in resource strings`;
- no leading amount (`""`, `GB`, `foo`): `no amount provided`, or `no byte amount provided`;
- an amount that cannot be read, or a suffix that is not one of the above (`0.0.0`, `.5.2`): `could not parse amount
  to a number`, or `could not parse byte amount to a number`;
- an amount whose exponent, or whose count of digits, the double cannot carry (`1e999999`, a mantissa of 40000
  zeros): `exponent too large`.

A builtin error is undefined unless `strict` is set, so `x := units.parse_bytes("foo")` binds nothing while a strict
evaluation raises `eval_builtin_error`.

The SI suffix moves the decimal exponent rather than multiplying, so a fraction answers exactly what OPA's own double
answers: `units.parse("0.0000005M")` is 0.5, and `units.parse("500m") == 0.5` holds. A byte suffix multiplies the
amount by its scale, and the result is a Rego number.
