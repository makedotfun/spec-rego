# L079-glob: glob.match with delimiters, glob.quote_meta

`glob.match(pattern, delimiters, subject)` is OPA's glob matcher, gobwas/glob v1.1.0's
semantics (OPA v1.23.0 vendors that version): `*` matches any run of characters that are
not separators, `**` matches any run including separators, `?` matches one character that
is not a separator, `[abc]` and `[a-c]` match one character (with `!` for negation), and
`{a,b}` tries each alternative. A backslash escapes the next character. `**` is only a
`*` that crosses separators, not the shell's globstar: `**/x` does not match `x`, and
`a/**/b` does not match `a/b`; `{**/,}x` is how that is spelled.

The delimiters decide the separators: `null` means none, so `*` crosses everything, while
an empty array means the default separator `.` (so `glob.match("*", [], "foo.bar")` is
false). Each delimiter must be one rune. Character classes are not limited by the
separators: `[.]` matches `.` even when `.` is a separator.

`glob.quote_meta(text)` escapes every meta character (`* ? [ ] { } \`) with a backslash,
so the result is a pattern matching the text literally.

## Errors

A wrong operand type is `eval_type_error` in OPA's words (`glob.match: operand 2 must be
one of {array, null} but got number`; a delimiter that is not a string, or not one rune,
is the same error on the element). A malformed pattern is `eval_builtin_error`
`glob.match: glob: syntax error at <byte offset>: <reason>` (unclosed `[` or `{`, an
empty class, a trailing backslash, a stray `}`). As with every builtin, a non-strict
call that errors is undefined instead of failing the query.

## Implementation

`src/builtins/glob.js` registers both builtins and checks the operands;
`src/builtins/glob/match.js` parses a pattern and matches it with a small NFA built by
Thompson construction, simulated over the subject's code points; `src/builtins/glob/quote.js`
is `quote_meta`. No dependencies, no I/O, no regular expressions.
