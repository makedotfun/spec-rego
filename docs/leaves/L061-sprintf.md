# L061-sprintf

`sprintf(format, args)` is Go's `fmt.Sprintf` over Rego values, as OPA v1.23.0's builtin presents them. The
implementation is `src/builtins/sprintf.js` (the format-string machine) with helpers in
`src/builtins/sprintf/` (`values.js` the operand model, `int.js`, `float.js`, `string.js`, `pad.js`).

## The operand model

The public examples fix how a Rego value stands to a verb, and the model follows them:

- `%v` and `%s` print a value's Rego text (`core/text.js` `textOf`): a string itself, a number as its own
  text (`2e308` prints `2e308`, a big integer every digit, `1.50` keeps its zero), `true`, `null`,
  `["there", 5, 3.14]`, `{"a": 1}`, `set()`. `%#v` quotes a string; `%+v` is `%v`. A precision truncates
  the text by runes, except on a number, where it is the precision of `%g` (float) or a minimum digit count
  (integer).
- A number written as an integer is an integer of any size for `%d %b %o %O %x %X %c %U %q`. A number written
  with a point or an exponent is a float — the 64-bit `big.Float` OPA's arithmetic reads a number as
  (L038-arith) — for `%e %E %f %F %g %G` and the hexadecimal float `%x`/`%X`. An integer-valued float still
  serves the integer verbs (`%d` of `1.0` is `1`, of `1e3` is `1000`), and an integer serves the float verbs
  (`%f` of `1` is `1.000000`).
- `%s` serves every type. `%q` serves a string (Go quoting; `%+q` ASCII-only, `%#q` backquotes when the
  string can stand raw, precision truncating by runes) and an integer (the quoted rune). `%x`/`%X` of a
  string is the hex of its UTF-8 bytes, precision limiting the bytes taken, the space flag separating them.
  `%t` serves a boolean; `%c` and `%U` an integer code point (an invalid one is U+FFFD for `%c`).
- Anything else is Go's bad-verb report, naming the argument in Go's type words: `%!d(string=hi)`,
  `%!d(*big.Float=3.14)`, `%!t(int64=1)`, `%!q(bool=true)`, `%!p(<nil>)`, a composite as `string=<its text>`.

## The format string

Flags `+ - space # 0`, width and precision as numbers or from arguments with `*` (a negative width
left-justifies, a negative precision is no precision), explicit indexes (`%[2]d`, `%[3]*.[2]*[1]f`; the next
verb continues after the indexed argument), and `%%` with width. Width counts runes; zero padding goes after
a number's sign and prefix and is turned off by `-` and, for integers, by a precision.

Go's reports stand throughout: `%!d(MISSING)` for a missing argument, `%!(BADINDEX)` for an index outside
the arguments (and for a `*` whose argument is no integer, the argument then serving the verb itself),
`%!(EXTRA int64=2, string=x)` for arguments left over (silenced once an explicit index reorders them), and
`%!(NOVERB)` for a trailing `%`.

## Numbers

Integer formatting is exact at any size: negative hex keeps its sign (`-ff`, `-0xff` under `#`), `#` prefixes
`0b`, a leading `0` for octal and `0x`/`0X`, `%O` prefixes `0o`, precision is a minimum digit count, and
precision 0 of zero prints no digits.

Float formatting rounds to nearest, ties to even, on the exact decimal expansion of the 64-bit binary value,
so `%.25f` of `0.1` is `0.1000000000000000000013553`. `%e`/`%f` default to six digits after the point. `%g`
without a precision prints the shortest digits that read back as the same float, in exponent form when the
exponent is below −4 or at least 6 (`100000`, `1e+06`, `0.0001`, `1e-05`); with a precision it keeps that
many significant digits (precision 0 counts as 1), in exponent form below −4 or at the precision, trailing
zeros removed unless `#` stands (`%#g` of `1.0` is `1.00000`). The hexadecimal float is `0x1.8p+00` form,
rounded ties-to-even at the precision. No Rego number is an infinity or a NaN, so those words never print; a
negative zero keeps its sign. A float past the double range still formats (`%e` of `1e400` is
`1.000000e+400`), as a `big.Float` does.

## Errors

A non-string format or non-array arguments is `eval_type_error` in the usual words
(`sprintf: operand 1 must be string but got number`), undefined when not strict and thrown when strict, like
every builtin. (A statically wrong call may be refused earlier by the type checker.)

## Decisions and uncertainties

The examples and DESIGN.md fix `%v`/`%s`, big integers, string byte/rune truncation and the common verbs.
Where they are silent, the choices above follow Go's `fmt` on the operand model stated, and these are the
places a hidden case could still differ:

- Whether `%d` of `1.0` and `%f` of `1` work (here they do) or report a bad verb, as a strict
  int64/float64 conversion would.
- The type words in bad-verb and extra reports (`int64` against `*big.Int` past that range, `*big.Float`,
  a composite as `string=`), and `%U` of a negative value (here Go's uint64 conversion).
- Float digits past the shortest form, which follow the 64-bit `big.Float` rather than a float64: `%.25f`
  of `0.1` and the 16 hex digits of `%x` of `3.14` differ from a double's.
- Widths and precisions are capped (width 1,000,000, precision 200,000) far past any result the runner
  compares, so a larger one prints short rather than exhausting memory.
