# L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space

The trim family, as OPA v1.23.0 defines it: Go's `strings.Trim`, `TrimLeft`, `TrimRight`, `TrimPrefix`,
`TrimSuffix` and `TrimSpace`.

`trim(s, cutset)` removes every leading and trailing rune of `s` that is in `cutset`, `trim_left` only the
leading ones and `trim_right` only the trailing ones. The cutset is a set of runes, not a string to match:
order and repetition in it do not matter, and removal stops at the first rune outside the set. So
`trim("¡¡¡foo, bar!!!", "!¡")` is `"foo, bar"`, `trim("...foo.bar...", ".fr")` is `"oo.ba"`, and an empty
cutset trims nothing. Runes are code points, so an astral character is one rune in the string and in the
cutset alike.

`trim_prefix(s, prefix)` and `trim_suffix(s, suffix)` are different: the whole second operand is removed
once, and only when `s` begins or ends with it exactly, so `trim_prefix("aaa", "a")` is `"aa"` and
`trim_prefix("¡¡¡foo, bar!!!", "¡¡¡bar")` is the string unchanged. An empty prefix or suffix removes nothing.

`trim_space(s)` removes leading and trailing white space as Go's `unicode.IsSpace` defines it: `\t`, `\n`,
`\v`, `\f`, `\r`, space, U+0085 and U+00A0, and beyond Latin-1 the Unicode White_Space property — U+1680,
U+2000–U+200A, U+2028, U+2029, U+202F, U+205F and U+3000. That is not JavaScript's `\s`: U+0085 is space
here, while U+FEFF and U+200B (zero width space) are not and stand.

A lone surrogate, the JavaScript string's invalid UTF-8, counts as U+FFFD when matching the cutset, as Go
decodes each invalid byte to U+FFFD; a lone surrogate in the cutset likewise puts U+FFFD in the set.

Every operand must be a string. A wrong type is the `eval_type_error` `<name>: operand <n> must be string
but got <type>` — for example `trim: operand 2 must be string but got null` — and in non-strict evaluation
the call is simply undefined.
