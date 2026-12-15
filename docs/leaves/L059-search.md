# L059-search: substring search

`contains`, `indexof`, `indexof_n` and `strings.count`, as OPA v1.23.0 defines them over Go's
`strings.Contains` and `strings.Count`, with positions counted in code points.

`contains` is a plain substring test: no normalisation, no case folding, and the empty search string is
contained in every string, the empty string included.

`indexof` is the code point index of the first occurrence, or -1 when there is none — runes, not bytes and
not UTF-16 code units, so `indexof("🍧🍨🧁🍰🍮", "🍮")` is 4. `indexof_n` is every occurrence's code point
index, left to right and non-overlapping: after a match the search resumes past it, so
`indexof_n("11111", "11")` is `[0, 2]`. Both refuse an empty search string with the `eval_builtin_error`
`indexof: empty search character` (likewise `indexof_n:`), even in the empty string; in non-strict
evaluation the call is simply undefined.

`strings.count` counts non-overlapping occurrences, as Go's `strings.Count` does, and an empty search
string counts one more than the number of code points: `strings.count("dummy", "")` is 6 and
`strings.count("", "")` is 1.

A non-string operand is the core operand type error under the builtin's own name (`contains: operand 1 must
be string but got number`): an `eval_type_error` in strict evaluation, and an undefined call otherwise.
