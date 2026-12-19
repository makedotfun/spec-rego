# L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space

OPA v1.23.0's trim builtins are Go's `strings` package. `trim(s, cutset)`, `trim_left` and `trim_right` strip
every code point of the cutset again and again from both ends, the left end or the right end, so
`trim("...foo.bar...", ".fr")` is `"oo.ba"` and an empty cutset strips nothing; the cutset is read by code
point, never UTF-16 unit. `trim_prefix(s, prefix)` and `trim_suffix(s, suffix)` strip a whole string once, only
when the operand begins or ends with it, so `trim_prefix("aaa", "aa")` is `"a"` and an absent prefix leaves the
string as it is. `trim_space(s)` strips Go's `unicode.IsSpace` set from both ends: the ASCII space characters,
U+0085, U+00A0 and the Unicode space separators U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F and
U+3000 — which holds U+0085, where JavaScript's whitespace does not, and leaves U+FEFF and U+200B standing. A
non-string operand throws `eval_type_error` naming its position, operands in order; strict mode raises it,
non-strict mode leaves the call undefined.
