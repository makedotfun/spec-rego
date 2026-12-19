# L045-min-max: max, min

`max(xs)` and `min(xs)` answer the greatest and least element of an array or a set under the total order of
values (null < boolean < number < string < array < object < set, then within the type), as OPA v1.23.0's
aggregates. Elements may be of any type, mixed freely: `max([1, "a", null, true])` is `"a"` and `min` of
the same is `null`; numbers compare by exact value, and of two equal elements the first in the array
stands. An empty array or set has no extreme, so the call is undefined — not an error, in strict mode too —
and that undefined propagates through a surrounding array, object or call. A non-collection operand throws
`eval_type_error` (`max: operand 1 must be one of {array, set} but got object`); strict mode raises it,
non-strict mode leaves the call undefined.
