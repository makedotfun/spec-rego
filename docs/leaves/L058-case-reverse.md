# L058-case-reverse: lower, upper, strings.reverse

`lower(s)` and `upper(s)` are Go's `strings.ToLower` and `strings.ToUpper` as OPA v1.23.0 calls them: each code
point is mapped on its own through Go's simple case map, one code point to one code point, with no regard to its
neighbours. A final sigma therefore lowercases to σ, never ς, and a character whose full case mapping is
several code points stands unchanged, so `upper("ß")` is `"ß"` (not `"SS"`), `lower("İ")` is `"İ"` and
`upper("ﬀ")` is `"ﬀ"`. `strings.reverse(s)` is the string's code points in reverse order: a surrogate pair stays
whole and a combining mark moves apart from its base. A non-string operand throws `eval_type_error` naming the
builtin and the operand's type — `strings.reverse`'s error names it `reverse`, as OPA writes it
(`reverse: operand 1 must be string but got number`). Strict mode raises these errors, non-strict mode leaves
the call undefined.
