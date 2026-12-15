# L055-concat-split: concat, split, strings.split_n

`concat`, `split` and `strings.split_n`, as OPA v1.23.0 defines them.

`concat(delimiter, collection)` joins an array or set of strings with the delimiter, in the
collection's own order: `concat("/", ["", "foo", "bar"])` is `"/foo/bar"`, and joining an empty
collection gives the empty string. A non-string element is the core operand element error
(`concat: operand 2 must be array of strings but got array containing number`).

`split(s, delimiter)` is Go's `strings.Split`: every occurrence of the delimiter separates and
empty parts are kept, so `split("a..b", ".")` is `["a", "", "b"]`. An empty delimiter splits into
code points (`split("test", "")` is `["t", "e", "s", "t"]`), `split("", "")` is `[]`, and
`split("", ".")` is `[""]`.

`strings.split_n(s, delimiter, n)` keeps only some of those parts and drops the rest: a positive
`n` keeps the first `n` parts, a negative `n` keeps the last `-n` parts, and `0` keeps none. The
dropped parts are not folded into a kept one: `strings.split_n("a.b.c.d", ".", 2)` is `["a", "b"]`
and with `-2` it is `["c", "d"]`. Asking for more parts than there are gives them all. The count
must be an integer number; `1.5` is refused with the `eval_type_error` `strings.split_n: operand 3
must be integer number but got floating-point number`, and in non-strict evaluation the call is
simply undefined.
