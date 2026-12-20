# L079-glob: glob.match, glob.quote_meta

`glob.match(pattern, delimiters, match)` and `glob.quote_meta(pattern)`, as OPA v1.23.0's
`v1/topdown/glob.go` over gobwas/glob v1.1.0 (the version OPA's go.mod pins). The pattern is
read with `builtins.StringOperand`, the delimiters as `null` (none) or
`builtins.RuneSliceOperand` — an empty array means the default single dot, and an element
that is not a string, or not exactly one rune, is refused in OPA's words — then the string
to match, in that order. A malformed pattern fails with gobwas's syntax error verbatim,
`glob: syntax error at <byte offset>: <reason>`.

The pattern language: literal text, `?` (one rune that is not a separator), `*` (any run of
non-separator runes), `**` (any run at all — it is not a globstar, so `a/**/b` does not
match `a/b`), character classes `[abc]`, `[a-c]`, negated with a leading `!` (classes are
not held back by separators), alternatives `{a,b}` (nestable, empty alternatives allowed),
and `\` escaping the next rune. Outside their contexts `}`, `]` and `,` are plain text. The
lexer's quirks are kept: in `[a-]` the `]` is taken as the range's high rune and the class
then runs off the end; `[]-a]` is the range `]`–`a`; an escape before a range's `-` is not
processed, so `[\-a]` is the range `\`–`a`. Matching is over Unicode code points.
`glob.quote_meta` escapes `* ? \ [ ] { }` and nothing else.

The implementation ports gobwas's lexer and stack parser (glob/lexer.js, glob/parse.js) so
offsets and reasons match Go's letter for letter, then compiles the tree to an NFA
(glob/match.js) whose state-set simulation accepts the same language in linear time.
