# L052-object-union

`object.union(a, b)` recursively merges two objects: shared keys whose values are both objects merge
recursively; every other conflict takes the right side's value whole (arrays and sets are replaced).
`object.union_n(xs)` folds that merge left to right over an array of objects starting from `{}`.
Non-object operands (or elements) are `eval_type_error` in OPA's operand wording; non-strict calls
are undefined. Keys match by value, including composite and number keys.
