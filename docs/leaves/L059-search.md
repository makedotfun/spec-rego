# L059-search

`contains`, `indexof`, `indexof_n` and `strings.count`, as OPA v1.23.0 evaluates them.

Indices count code points, not bytes or UTF-16 units. `indexof_n` reports overlapping matches,
resuming one code point behind each; `strings.count` counts non-overlapping matches. An empty needle is an `eval_builtin_error` ("empty search character")
for `indexof` and `indexof_n`, holds for `contains`, and makes `strings.count` the code point
count of the haystack plus one. A non-string operand is an `eval_type_error` naming the operand
position, checked left to right.
