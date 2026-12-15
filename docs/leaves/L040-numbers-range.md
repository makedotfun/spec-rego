# L040-numbers-range

`numbers.range(a, b)` is every integer from `a` to `b` inclusive, ascending or descending as
the bounds lie. `numbers.range_step(a, b, step)` strides by a positive integer `step` towards
`b`, stopping at the last value that does not pass `b`; a step larger than the span gives `[a]`.

Bounds must be integer numbers: a floating-point bound is an `eval_type_error` naming the
operand, and a step that is not a positive integer is an `eval_builtin_error`
(`numbers.range_step: step must be a positive integer`). The walk is exact bigint arithmetic,
so bounds past 2^53 keep every integer. A positive step past the core integer digit cap
exceeds any span the bounds can name and gives `[a]`.
