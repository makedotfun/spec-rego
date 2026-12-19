# L061-sprintf

`sprintf(format, values)`: Go's `fmt.Sprintf` over Rego values, with OPA's pre-processing of each value: a
number whose text has a point or exponent is a float64 (or its own text as a string when that overflows or
underflows to zero, so `sprintf("%v", [2e308])` is `"2e308"`), any other number is an int64 or a big.Int
past int64 (so `%s` prints a big integer but is a bad verb for a small one), a string is itself, and
everything else is its Rego text as a string (`true`, `{1, 2}`, `{"a": 1}`; `%T` of any of them is
`string`, of numbers `int64`/`float64`/`*big.Int`). Flags (`#`, `0`, `-`, `+`, space), width and precision
(numbers, `*`, `[n]*`), explicit indexes `[n]`, and verbs `v t b c d o O q x X U e E f F g G s %` follow
Go's fmt, including its bad-verb, missing, extra and bad-index annotations; an explicit precision rounds
the float's exact value ties-to-even, and `%g`/`%v` use the shortest digits with Go's exponent thresholds.
Width and precision count code points, except `%x`/`%X` precision on a string, which counts bytes. A
non-string format or non-array values throws `eval_type_error`; strict mode raises it, non-strict mode
leaves the call undefined, as OPA v1.23.0's builtins do.
