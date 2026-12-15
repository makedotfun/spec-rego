# L058-case-reverse: case mapping and string reversal

`lower`, `upper` and `strings.reverse`, as OPA v1.23.0's wrappers over Go's `strings.ToLower`,
`strings.ToUpper` and a `[]rune` reversal.

Case mapping is per rune — Unicode's simple case mapping (`unicode.ToLower` / `unicode.ToUpper`), one rune to
one rune, with no look at neighbouring runes and no locale. It is therefore not JavaScript's whole-string
mapping, which applies the full mappings: `upper("ß")` is `"ß"`, not `"SS"`; `lower("İ")` is `"İ"`, not
i + U+0307; the `ﬀ` ligature and `ᾀ` likewise stand under `upper`, and `lower("ΟΣ")` is `"οσ"`, with σ rather than
a word-final ς. Mappings that do apply include Go's quirks: the Kelvin sign `K` lowers to `k`, the long s `ſ`
uppers to `S`, `µ` uppers to `Μ`, `ı` uppers to `I`, `ẞ` lowers to `ß`, the digraph `ǅ` lowers to `ǆ` and
uppers to `Ǆ`, `ᾈ` lowers to `ᾀ` but does not upper, and Cherokee `Ꭰ` and `ꭰ` swap.

`strings.reverse` reverses runes (code points), not grapheme clusters: a combining mark, a variation selector
or a zero-width joiner moves on its own, so reversing the keycap `2️⃣` gives the enclosing mark, then the
variation selector, then `2`. Reading a string as runes replaces each invalid UTF-8 byte with U+FFFD — a lone
surrogate here — and `lower` and `upper` do the same, as Go's `strings.Map` does; a properly encoded U+FFFD is
kept as an ordinary rune.

A non-string operand is the core operand type error under the builtin's own name (`lower: operand 1 must be
string but got number`, `strings.reverse: operand 1 must be string but got object`): an `eval_type_error` in
strict evaluation, and an undefined call otherwise.
