# L079-glob: Glob matching

`glob.match(pattern, delimiters, string)` and `glob.quote_meta(pattern)`, as OPA v1.23.0's builtins over
gobwas/glob.

`glob.match` matches the whole string against the pattern: `*` is any run of non-delimiter characters, `**`
any run at all (a super-asterisk, not a globstar: `**/x` still needs the `/`, and `a/**/b` does not match
`a/b`), `?` one non-delimiter character, `[...]` one character of a class, `{a,b}` one of its alternatives,
and `\c` the literal `c`. Alternatives nest, and an alternative may be empty (`{**/,}x` matches `x`). A comma
outside alternatives is a literal; a `}` with no `{` open is a syntax error. Matching is over code points, as
gobwas matches over runes, and is a nondeterministic-automaton simulation, so no pattern/string pair is
exponential.

A class is either a single range or a list, never a mixture: `[lo-hi]` (negated `[!lo-hi]`) when the content
is exactly three characters with an unescaped `-` in the middle, and otherwise the list of its characters
(`[abc]`, `[!abc]`) with `-` a literal member. So `[a-z0-9]` is the list a, -, z, 0, 9 — it matches `-` and
not `5` — while `[--0]` is the range from `-` to `0`, and `[a\-z]` the list a, -, z. `^` does not negate.
The delimiters limit only `*` and `?`: a class and a literal match a delimiter character freely (`[!a]` with
delimiter `.` matches `.`).

Delimiters: `null` is none, an empty array is the default `["."]`, and each element of a non-empty array must
be a single character (one code point); an empty or multi-character element is an operand type error,
`glob.match: operand 2 must be array of single-character strings`, so the call is undefined unless builtin
errors are strict.

`glob.quote_meta` is OPA's, not gobwas's `QuoteMeta`: it escapes asterisks only. Every `*` becomes `\*`;
`?`, `[`, `]`, `{`, `}`, `!`, `-`, `,` and `\` are left as they are, so `glob.quote_meta("*.github.com")` is
`\*.github.com` and `glob.quote_meta("?[]{}")` is `?[]{}`, unchanged.

Errors are OPA's. A wrong operand type is `eval_type_error` in operand order (`glob.match: operand 1 must be
string but got number`; operand 2 `must be one of {null, array}`, or, for a non-string element, `must be
array of strings but got array containing number`). A malformed pattern is `eval_builtin_error` carrying
gobwas's syntax error, `glob.match: glob: syntax error at <byte offset>: <reason>` — for example
`glob.match("{a,b", null, "a")` fails with `glob.match: glob: syntax error at 4: unclosed \`{\``. The reasons
are `unclosed \`{\``, `unclosed \`[\``, `unclosed \`\\\`` for a trailing backslash, `unexpected \`}\``,
`empty character class` for `[]` and `[!]`, and ``invalid range `z-a` `` for a range whose low end is past
its high end; an unclosed construct reports the offset at the end of the pattern, the others at the construct
or character at fault, counted in UTF-8 bytes. Without strict builtin errors every one of these calls is
simply undefined.
