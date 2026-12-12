# L058-case-reverse

`lower`, `upper` and `strings.reverse`, in `src/builtins/case-reverse.js`. The leaf's row is in
DESIGN.md "Leaves"; its examples are `examples/L058-case-reverse.json`.

## Semantics (OPA v1.23.0)

`lower`/`upper` are Go's `strings.ToLower`/`ToUpper`: each rune maps through
`unicode.ToLower`/`ToUpper`, one rune to one rune, never a multi-rune expansion. JS's whole-string
`toLowerCase`/`toUpperCase` do expand (`'İ'.toLowerCase()` is `"i\u0307"`, `'ß'.toUpperCase()` is
`"SS"`), so the implementation maps one code point at a time: it takes JS's single-character map only
when that map is exactly one code point, else keeps the code point.

A sweep of all 1,112,064 code points against OPA v1.23.0 found the only code points where that rule
still differs from Go, fixed explicitly in the file: `U+0130` lower is `i`, and 27 Greek
ypogegrammeni letters upper to their capitals (`U+1F80`–`U+1F87`, `U+1F90`–`U+1F97`,
`U+1FA0`–`U+1FA7` map +8; `U+1FB3`, `U+1FC3`, `U+1FF3` map +9).

`strings.reverse` reverses by rune (code point), not by grapheme: the combining marks of `"2\uFE0F\u20E3"`
and the two regional indicators of a flag swap places, and `"e\u0301"` becomes `"\u0301e"`.

## Errors

A non-string operand is an `eval_type_error` in OPA's words (`operands.js`): `lower`/`upper` name
themselves, and `strings.reverse` reports as `reverse`, as the design's examples pin down
(`reverse: operand 1 must be string but got number`). Without strict mode the call is undefined; a
literal of the wrong scalar type and a wrong arity are compile-time `rego_type_error`s from the type
checker (`lower: invalid argument(s)`, `lower: arity mismatch`), matching OPA's CLI word for word.

## Verification

`test/L058-case-reverse.js` (10 tests: basics, the never-expands cases, titlecase/Greek,
ypogegrammeni, round-trips, rune reversal, the design's eight examples as modules, strict/non-strict
errors, literal type/arity errors, output-argument unification).

Differential check against OPA v1.23.0 (`/tmp/l058-diff.mjs`): 690 strings each for `lower`, `upper`
and `strings.reverse` — 190 curated (ASCII, Chinese, accented Latin, Greek, Turkish `İ`/`ı`, German
`ß`, ligatures, astral emoji, combining characters, empty, round-trips, the tricky code points) plus
500 random fuzz strings — all pass; 30/30 strict data-driven error cases match OPA
(`--strict-builtin-errors`, code and message); 9/9 literal error cases match OPA's CLI.
