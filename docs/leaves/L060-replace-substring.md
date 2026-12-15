# L060-replace-substring

`replace`, `strings.replace_n`, `substring`, as OPA v1.23.0 (which is Go's `strings` package):
`replace(s, old, new)` swaps every non-overlapping occurrence of `old`, left to right, and an
empty `old` matches before every code point and at the end (`replace("abc", "", "-")` is
`"-a-b-c-"`). `strings.replace_n(patterns, s)` hands the pattern object's pairs to Go's replacer
in OPA's key order, so at each position the first pattern in that order that matches wins — not
the longest (`{"f": "x", "foo": "xxx"}` turns `"foobar"` into `"xoobar"`) — replaced text is
never re-scanned, and an empty pattern inserts its replacement at every position, before a
pattern that also matches there and at the end (`{"": "X", "a": "Y"}` turns `"ab"` into
`"XYXbX"`). `substring(s, start, length)` counts code points: a negative start is the builtin
error `substring: negative offset`, a start at or past the end gives `""`, any negative length
gives the remainder, and a length past the end is clamped. A fractional start or length is not
an error; the call is undefined, as OPA's number-to-int conversion failing leaves it.

Wrong operand types are the core operand type error (`replace: operand 1 must be string but got
number`), checked in operand order; a pattern object holding a non-string key or value is
refused in OPA's own words (`strings.replace_n: operand 1 non-string key found in pattern
object`), after both operands' types are checked. Strict versus undefined is the evaluator's
business, as everywhere.
