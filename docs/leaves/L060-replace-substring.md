# L060-replace-substring: replace, strings.replace_n, substring

`replace(s, old, new)` is Go's `strings.ReplaceAll`, as OPA v1.23.0's builtin is: every non-overlapping
match of `old`, left to right, is replaced by `new`, and the replacement is never re-scanned. An empty `old`
matches before every rune and at the end, so `new` is inserted at every code-point boundary —
`replace("abc", "", "-")` is `"-a-b-c-"`, and on the empty string it is just `new`.

`strings.replace_n(pattern, s)` is Go's `strings.NewReplacer` built from the pattern object's entries.
Objects iterate in compare order, so the pairs reach the replacer in sorted key order, and that order is the
priority: scanning `s` left to right, at each position the first pattern in key order that matches there
wins — not the longest match, so `strings.replace_n({"a": "y", "aa": "x"}, "aa")` is `"yy"` — its
replacement is emitted without being re-scanned (no chaining), and the scan resumes after the matched text;
where nothing matches, one code point is copied. The empty pattern is the smallest key and matches at every
boundary: its replacement is emitted before each code point or match and at the end, while a non-empty
pattern matching at that position still replaces its text, so `strings.replace_n({"": "X", "a": "Y"}, "ab")`
is `"XYXbX"`. No patterns returns `s` unchanged. A non-string key or value in the pattern object is the
`eval_type_error` `strings.replace_n: operand 1 non-string key found in pattern object` (or `non-string
value`), found in entry order.

`substring(s, start, length)` counts code points, never UTF-16 units, so an astral character is one index.
It is the portion of `s` from `start`, of the given length, clamped to the end of `s`; any negative length
is the remainder, a start at or past the end is `""`, and a negative start is the `eval_builtin_error`
`substring: negative offset` — a negative start never counts from the end. The indices are OPA's integer
operands: a plain integer in int64 range exactly, any other number read as a float64 that must land on an
integer, so `2.0` and `1e1` are indices while `1.5` is `substring: operand 3 must be integer number but got
floating-point number`; that float64 reading also decides the extremes, an out-of-int64-range index
converting as Go converts it, to the smallest int64, so a huge length is the remainder and a huge start is
a negative offset.

Every operand is checked in position order (`replace: operand 2 must be string but got number`, and so on)
and a failure always throws; whether it stops the query under `--strict-builtin-errors` or only leaves the
call undefined is the evaluator's business, as for every builtin.
