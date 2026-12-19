# L059-search: contains, indexof, indexof_n, strings.count

`contains(s, substr)` is Go's `strings.Contains`, so the empty substring is contained in every string.
`indexof(s, substr)` is the code point index of the first occurrence, or `-1`, and `indexof_n(s, substr)` the
code point indices of every non-overlapping occurrence, or `[]`; a character past the BMP advances an index by
one, never by its two UTF-16 units. Both refuse the empty search string with `eval_builtin_error`
(`indexof: empty search character`). `strings.count(s, substr)` is Go's `strings.Count`: the non-overlapping
occurrences, with the empty substring counted once before, between and after every code point
(`strings.count("dummy", "")` is 6). A non-string operand throws `eval_type_error`; strict mode raises these
errors, non-strict mode leaves the call undefined, as OPA v1.23.0's builtins do.
