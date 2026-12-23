# L074-regex-find: regex.find_n, regex.find_all_string_submatch_n

The two builtins are OPA v1.23.0's (`v1/topdown/regex.go`) over Go's `regexp`, built on
L073-re2's `compileRegex`. Both check the pattern and the value are strings and the count is an
integer number, in that order, and only then compile the pattern, so a bad pattern is reported
after every operand error, as an `eval_builtin_error` carrying Go's message:
`regex.find_n: error parsing regexp: missing closing ]: \`[\``. The count is OPA's IntOperand,
which reads the number's text as a signed 64-bit integer: a decimal point is allowed only when
zeros follow it and at most nineteen characters follow the sign, so `2.0` counts while `2e0`,
`1.5` and `9223372036854775808` are
`operand 3 must be integer number but got floating-point number`.

The matches are Go's `FindAllString` and `FindAllStringSubmatch`: successive non-overlapping
leftmost-first matches, at most `n` of them, all of them for any negative `n` (not only `-1`),
and none for `n = 0`; no match at all is the empty array, never undefined. An empty match
abutting the end of the previous match is ignored and the scan steps one code point past it, as
Go's `allMatches` does, so `a*` over `"baa"` finds `""` and `"aa"` with no final `""`, `x*`
over `"axbx"` finds `""`, `"x"` and `"x"`, and the empty pattern over `"ab"` finds three empty
matches. Anchors and word boundaries still see the whole text on every step, so `(?m)^b` finds
the `b` after a newline and `a$` finds nothing in `"a\n"`.

`regex.find_all_string_submatch_n` answers each match as an array of the whole match followed by
every capture group in order, named groups included by position; a group that did not take part
is the empty string, as Go writes it, so `(a)|(b)` over `"ab"` is `[["a", "a", ""], ["b", "",
"b"]]`.

Tests: `test/L074-regex-find.js` (expected outcomes are OPA v1.23.0's).
