# L043-count: count

`count(x)`, as OPA v1.23.0 defines it: the number of elements of an array or a set, the number of keys of an
object, and the number of runes of a string.

The count is shallow. A nested collection is one element however much it holds, so
`count([[1, 2, 3], [4]])` is `2` and `count({"a": {"b": 1}})` is `1`. Duplicates are the value's own business:
an array keeps them (`count([1, 1])` is `2`), while a set or an object has already dropped them
(`count({1, 1, 2})` is `2`, `count({"a": 1, "a": 2})` is `1`). Object keys may be any value, and each counts
once. The empty array, object, set and string all count `0`.

A string is counted in runes — code points — never in bytes or UTF-16 code units. So `count("åäö")` is `3`,
`count("日本語")` is `3` and `count("😀")` is `1`, an astral character being one rune. Nothing is normalised or
folded into grapheme clusters: a combining mark is a rune of its own (`count("e\u0301")` is `2`, where the
precomposed `count("\u00e9")` is `1`), a flag is its two regional indicators, and a ZWJ sequence counts its
joiners. A lone surrogate, the JavaScript string's invalid UTF-8, counts as one rune, as Go decodes each
invalid byte to U+FFFD; a surrogate pair spells the one astral code point it encodes.

Any other operand — `null`, a boolean, a number — is an `eval_type_error` in OPA's words, with the accepted
types in OPA's order: `count: operand 1 must be one of {array, object, set, string} but got number` (likewise
`but got null`, `but got boolean`). In non-strict evaluation the call is simply undefined; strict evaluation
reports the error. A literal of a wrong type, such as `count(1)`, never reaches evaluation: the type checker
refuses it first.
