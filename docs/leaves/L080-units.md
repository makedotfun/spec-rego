# L080-units: units.parse, units.parse_bytes

A quantity string is an amount and a suffix, in double quotes if the string carries them (`"100TI"`).
The amount is a decimal number — a sign, digits with an optional decimal point (`.5` and `5.` both
read), and scientific notation when an `e` or `E` is followed by an optionally signed exponent. An
`e` that is not followed by an exponent is the exa suffix, so `5E` is five exa and `5e3K` is five
thousand kilo. Suffixes are read lower-case, with one exception: in `units.parse` a lone `m` is
milli (a thousandth) and `M` is mega, while in `units.parse_bytes` `m` is mega as the other byte
suffixes are. The decimal suffixes `k`, `M`, `G`, `T`, `P`, `E` multiply by powers of a thousand and
the binary suffixes `Ki`, `Mi`, `Gi`, `Ti`, `Pi`, `Ei` by powers of 1024; `units.parse_bytes` also
takes a trailing `b` on either (`KB`, `KiB`). A bare amount is its own value.

The value is exact, as OPA's is since its issue 4856: the amount's digits times the suffix's
integer, a milli being a shift of the decimal point, so `500m`, `0.0005K` and `0.0000005M` are each
exactly 0.5 and `1.1Ki` is exactly 1126.4. `units.parse` writes that decimal plainly, with no
trailing zeros and no decimal point on an integer (`1G` is `1000000000`). `units.parse_bytes` rounds
it to the nearest integer, halves away from zero (`1.1KiB` is 1126, `2.5` is 3, `-2.5` is -3).

The errors are OPA's, as `eval_builtin_error` under the builtin's name: `no amount provided` (or
`no byte amount provided`) when the string carries no amount (`""`, `"G"`, `"foo"`), `could not
parse amount to a number` (likewise with `byte`) for a malformed amount (`0.0.0`, `.5.2`) or a
suffix neither builtin knows, `spaces not allowed in resource strings` for a space anywhere in the
string, and `exponent too large` for an amount whose magnitude passes the bound, however it is
written — `1e999999`, `1e-999999`, a 40001-digit integer — while a long mantissa of low exponent
(`1.` followed by 40000 zeros) and a large exponent within the bound (`1e30000`) are accepted. A
non-string operand is the usual `eval_type_error`; whether any of these stops the query or only
leaves the call undefined is the evaluator's strict-builtin-errors switch, as for every builtin.
