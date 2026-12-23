# L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta

The two builtins are OPA v1.23.0's (`v1/topdown/glob.go`) over gobwas/glob. `glob.match` checks
its operands in OPA's order — pattern, delimiters, the string to match — and compiles the pattern
only after all three, so a bad pattern is reported after every operand error, as an
`eval_builtin_error` with gobwas/glob's message unchanged. Delimiters of `null` mean none, an
empty array means the default `["."]`, and otherwise each element must be a single character: a
longer, empty or non-string element is
`operand 2 must be array of runes but got array containing <type>`.

In the pattern, `*` is any run of non-delimiter characters, `**` any run at all (so `**/x` does
not match `x`), and `?` one non-delimiter character; a run of asterisks is read in pairs, so
`***` is `**` then `*`. `[abc]`/`[!abc]` and `[a-z]`/`[!a-z]` are one character in or not in the
list or range, and classes are not limited by the delimiters. A class is a list or a single
range, never both: `[a-cx]` is `expected close range character`, `[a-]` and `[abc` are
`unexpected end of input`, `[]` and `[!]` are `could not parse range`, and `[z-a]` is
`hi character 'a' should be greater than lo 'z'`, while equal ends are allowed and a `-` that is
not between a range's ends is a list character, as in `[-a]` and `[ab-c]`. `{a,b}` is an
alternative of patterns, nesting and empty alternatives included; an unclosed `{` is not an
error, the alternatives run to the end of the pattern, and outside braces `,` and `}` are literal.
`\` escapes the next character, in text and in a class list; a trailing `\` is dropped, so `abc\`
matches `abc`. Matching is over Unicode code points, as Go's runes are.

`glob.quote_meta(s)` escapes gobwas/glob's meta characters `* ? \ [ ] { }` with a backslash and
leaves everything else, commas included, alone, so `glob.quote_meta("{foo*}")` is `\{foo\*\}`.

The pattern lexer and parser are in `src/builtins/glob/parse.js`; the matcher is a plain NFA
simulation in `src/builtins/glob.js`, so no pattern makes matching exponential.

Tests: `test/L079-glob.js` (expected outcomes are OPA v1.23.0's).
