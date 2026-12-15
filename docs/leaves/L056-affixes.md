# L056-affixes: prefix and suffix matching

`startswith`, `endswith`, `strings.any_prefix_match` and `strings.any_suffix_match`, as OPA v1.23.0's
wrappers over Go's `strings.HasPrefix` and `strings.HasSuffix`.

`startswith` and `endswith` are plain prefix and suffix tests: no normalisation, no case folding, and the
empty prefix or suffix matches every string, the empty string included.

The `any_*_match` pair generalise them. Each operand is a string, an array of strings or a set of strings —
a lone string counts as a one-element collection — and the result is true when some string of the first
operand has some prefix (or suffix) of the second. An empty collection on either side matches nothing, but
an empty prefix or suffix inside the second operand matches any string of the first, the empty string
included: `strings.any_prefix_match([""], [""])` is true, `strings.any_prefix_match([], [""])` is false.

Both operands are validated whole before any matching, so a non-string element anywhere is an error even
after a pair that would already match: `strings.any_prefix_match("a/b/c", ["a/", 1])` is the
`eval_type_error` `strings.any_prefix_match: operand 2 must be array of strings but got array containing
number` in strict evaluation, and an undefined call otherwise. An operand that is none of string, set or
array is refused as `operand 1 must be one of {string, set, array} but got number`, and a non-string operand
of `startswith` or `endswith` as `startswith: operand 2 must be string but got number`.
