# L079-glob: glob.match, glob.quote_meta

`glob.match(pattern, delimiters, match)` is gobwas/glob as OPA v1.23.0 compiles it. `*` matches any run of
non-delimiter characters and `**` any run at all, so `**/x` does not match `x` (the slash is a literal) while
`{**/,}x` does. `?` is one non-delimiter character. `[...]` is one character of a list or of a single lo-hi
range, negated by a `!` right after the `[`; `^` is an ordinary list character, a list and a range do not mix
(`[a-cx]` is an error, `[ab-c]` is a list holding `-`), and a class is not bound by the delimiters. `{a,b}`
alternatives nest and may be empty, and `\c` is the literal c. Delimiters: `null` is none, `[]` defaults to
`["."]`, and every element must be a single rune.

The lexer/parser quirks stand: an unclosed `{` ends at the pattern's end, a trailing `\` is dropped, `}` and `,`
outside braces and `]` outside a class are literals, and invalid classes carry gobwas's error words
(`unexpected end of input`, `expected close range character`, `could not parse range`,
`hi character '…' should be greater than lo '…'`).

`glob.quote_meta(s)` backslash-escapes exactly `* ? \ [ ] { }`.

Tests: `test/L079-glob.js` (expected outcomes are OPA v1.23.0's).
