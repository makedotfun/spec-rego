# L061-sprintf

`sprintf(format, values)`, as OPA v1.23.0 has it (v1/topdown/strings.go builtinSprintf) over Go's `fmt.Sprintf`
(Go 1.27, the Go OPA v1.23.0 is built with: fmt/print.go, fmt/format.go, strconv/ftoa.go and quote.go,
math/big/intconv.go). Every rule below was checked with `opa eval --format json` of OPA v1.23.0, strict
(`--strict-builtin-errors`) and not.

## Files

| file | holds |
|---|---|
| `src/builtins/sprintf.js` | the builtin: operand checks, each Rego value made into OPA's Go argument |
| `src/builtins/sprintf/printf.js` | Go's `doPrintf`: directives, `[n]`, `*`, and the `%!` texts |
| `src/builtins/sprintf/state.js` | one directive's flags, width and precision; padding |
| `src/builtins/sprintf/integers.js` | int64 (fmtInteger, %c, %q, %U) and `*big.Int` (its own Format) |
| `src/builtins/sprintf/floats.js` | float64 (%v %e %E %f %F %g %G %x %X %b and the # flag) |
| `src/builtins/sprintf/strings.js` | strings (%s %q %x %X) and Go's quoting |

## The arguments

`format` must be a string (operand 1) and `values` an array (operand 2), else the eval_type_error `sprintf: operand
<n> must be <string|array> but got <type>`. Each element of `values` becomes a Go value before Go formats it:

- a number whose text has `.`, `e` or `E` is a float64, so `1.0` prints as `1` under `%v` and `%d` is
  `%!d(float64=1)`; when no float64 holds it (`2e308`) it is its text as a Go string;
- any other number is an int64, or a `*big.Int` past the int64 range;
- a string is a string; any other value is its Rego text as a string (`[1, "a"]`, `{"a": [2], "b": 1}`, `set()`,
  `true`, `null`).

## Go's fmt

- Flags `# 0 + - space`, width and precision (`*` takes an int64 argument of at most a million either way, else
  `%!(BADWIDTH)` / `%!(BADPREC)`; a negative `*` width means `-`), and `%[n]` argument indexes (`%!v(BADINDEX)`;
  an index makes no `%!(EXTRA …)`).
- A verb with no argument left is `%!v(MISSING)`; arguments left over are `%!(EXTRA int64=1, string=a)`; a format that
  ends inside a directive is `%!(NOVERB)`; `%%` ignores flags and takes no argument.
- A verb the argument's type has no use for is `%!v(<type>=<value>)`, the value printed under `%v` with the same
  flags; `%T` is the type: `int64`, `*big.Int`, `float64`, `string`. A `*big.Int` names a bad verb itself:
  `%!e(big.Int=<digits>)`.
- Widths count runes. `%s` and `%q` precision counts runes, `%x` of a string counts bytes. `%q` escapes what Go's
  `strconv.IsPrint` refuses; `%+q` escapes all but printable ASCII; `%#q` uses back quotes when Go's
  `strconv.CanBackquote` allows.
- Floats are exact: without a precision the shortest digits that read back as the same double, with one the double's
  whole decimal expansion rounded half to even (`%.0f` of 2.5 is `2`, `%.2f` of 1.005 is `1.00`).

## Known gaps

- `%p` of a `*big.Int` is a memory address in Go, different on each run; here it is
  `%!p(*big.Int=&{false [<words>]})`.
- Go's `strconv.IsPrint` is matched by Unicode general category (L, M, N, P, S and the space); a rune whose category
  changed between Unicode versions may be quoted differently.
- A result over the case runner's 64 KiB limit (`%1000001d`) is right but reported as too big by the runner.
