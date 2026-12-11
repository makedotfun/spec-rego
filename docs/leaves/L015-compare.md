# L015-compare

The six comparison builtins — `equal` (`==`), `neq` (`!=`), `lt` (`<`),
`lte` (`<=`), `gt` (`>`), `gte` (`>=`) — in `src/builtins/compare.js`.

The catalogue declares each as `(any, any) => boolean`, so every pair of
values is comparable and none of them raises a builtin error: a comparison
of unlike types is decided by OPA's type order (null < boolean < number <
string < array < object < set), never by an exception.

The implementation is one reading of the sign of the shared core's
`compare(a, b)` per builtin. That keeps all six consistent with each
other (`a <= b` exactly when `a < b` or `a == b`), with the order objects
and sets iterate in, and with exact-number equality: `1 == 1.0`, and
integers beyond double precision keep every digit.
