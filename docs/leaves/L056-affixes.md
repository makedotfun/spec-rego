# L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match

`startswith(s, prefix)` and `endswith(s, suffix)` are Go's `strings.HasPrefix` and `strings.HasSuffix`; the
empty affix matches every string. `strings.any_prefix_match(strings, prefixes)` and
`strings.any_suffix_match(strings, suffixes)` take a string or an array or set of strings for each operand
and answer whether any string has any of the affixes; an empty collection matches nothing and an empty affix
matches any string there is. Both operands are checked whole before matching, as OPA v1.23.0 does, so a
non-string element throws `eval_type_error` (`strings.any_prefix_match: operand 2 must be array of strings
but got array containing number`) even after a match, and an operand of another type names
`one of {string, set, array}`. Strict mode raises these errors, non-strict mode leaves the call undefined.
