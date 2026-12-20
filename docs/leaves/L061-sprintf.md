# L061-sprintf — Go's fmt over Rego values

`sprintf(format, values)` is Go's `fmt.Sprintf` over the arguments OPA converts first
(topdown `sprintf`): a number whose text is an integer becomes an `int64`, or a `*big.Int`
past int64's range; any other number becomes a `float64`; a string stays itself; every
other value becomes its Rego text as a string (`true`, `null`, `[1, "a"]`, `{"a": 1}`,
`set()`). That conversion decides which verbs can succeed: `%d` of `4.5` is
`%!d(float64=4.5)`, `%t` never succeeds, `%s` of a `*big.Int` prints its digits because
`big.Int` is a `Stringer`, and `%q` of one is `%!q(big.Int=…)`.

`src/builtins/sprintf.js` registers the builtin and runs the format: flags (`#0+- `),
width and precision as numbers or `*` arguments, explicit indexes (`%[2]s`, `%[2]*[1]d`),
then the verb. The bad forms are output, never errors: `%!verb(type=value)` with the
value printed under the same flags, `%!verb(MISSING)`, `%!verb(BADINDEX)`,
`%!(BADWIDTH)`, `%!(BADPREC)`, `%!(NOVERB)`, and a trailing `%!(EXTRA type=value, …)`
when no index reordered the arguments. `%%` ignores its width. The plus flag signs every
numeric verb but `%v`, where only a `*big.Int` honours it; the space flag signs `%v` too.
Width counts runes; zero padding fills an integer's digits to the width with the sign
counted and any `#` prefix outside it, and goes after a float's sign, before its `0x`.

`sprintf/float.js` is strconv's float formatting. A finite double is `mantissa * 2^exp`
exactly, so the exact decimal expansion is a BigInt computation and every rounding is
round-half-even on those digits: `%f` and `%e` at any precision, `%g` with its exponent
threshold (no precision means the shortest round-trip digits with a threshold of 6, and
`%#g` pads those digits to at least six significant figures), `%x` as `0x1.ffp+07`
(`%#x` pads the fraction to four hex digits, `%#X` only keeps the point), and `%b` as the
binary exponent form `4503599627370496p-52`.

`sprintf/int.js` is the integer and rune verbs over a bigint — bases, precision as a
minimum digit count (precision 0 of zero is no digits and no sign), the `#` prefixes
(`%#O` carries `0o` and, for an int64 only, a leading zero beside it), `%c` with U+FFFD
outside the rune range, `%U` reading the value as uint64, and strconv's quoting for `%q`
(`%+q` ASCII-only, `%#q` backquoted when `CanBackquote` holds). String `%x` is the hex of
the UTF-8 bytes, precision cutting bytes where `%s` and `%q` cut runes.

One form is deliberately not reproduced: `%p` of a `*big.Int` prints the pointer's
address in Go, which differs from run to run; here it is the bad-verb form. No case can
pin an address, so nothing checkable is lost.

Verified against the pinned OPA v1.23.0 binary: 4,733 structured format/argument cases
(4,730 identical, the three differences all `%p` addresses) and 14,000 fuzzed cases over
random doubles, integers, unicode strings and random flag/width/precision/verb
combinations, all identical.
