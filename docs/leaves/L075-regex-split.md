# L075-regex-split: Splitting on a pattern

`regex.split(pattern, string)`, as OPA v1.23.0's builtin over Go's regexp (RE2 syntax,
leftmost-first matching): Go's `(*Regexp).Split(string, -1)`, the substrings of `string` between
the successive non-overlapping matches of `pattern`. So `regex.split("a", "banana")` is
`["b", "n", "n", ""]`, `regex.split("z+", "pizza")` is `["pi", "a"]`, a pattern that never matches
gives `[string]`, and capture groups are not returned as pieces.

The walk over the matches is Go's `allMatches`: an empty match is taken, the search then advances
one code point, and an empty match at the end of the previous match is passed over. Split's own
edges are Go's too. A non-empty pattern on `""` is `[""]`, whatever it would match, while the empty
pattern on `""` is `[]`. Empty matches at the ends yield no leading or trailing piece, so
`regex.split("", "abc")` and `regex.split("x*", "ab")` are `["a", "b", "c"]` and `["a", "b"]`, and
`regex.split("^", "ab")` and `regex.split("$", "ab")` are both `["ab"]`. A match that ends at the
end of the text does leave a trailing `""`, so `regex.split("[a-z]+$", "foobar baz")` is
`["foobar ", ""]` and `regex.split("b*", "ab")` is `["a", ""]`.

The pattern is RE2's: alternation prefers the earlier branch, quantifiers are greedy unless lazy
(`a+?`) or the `U` flag swaps them, `i` folds case, `m` makes `^` and `$` line anchors (otherwise
they are the ends of the text, like `\A` and `\z`), and `s` lets `.` match a newline (otherwise it
matches any code point but `\n`). Flags scope as RE2 scopes them: `(?i:..)` to its group, a bare
`(?i)` to the rest of the enclosing group, alternatives after it included, and `(?-i)` turns a flag
back off. Character classes take ranges, negation, a literal `]` first, the Perl classes `\d`, `\s`
(Go's ASCII set `[\t\n\f\r ]`, without `\v`) and `\w` with their capitals, POSIX classes
`[:alpha:]` and negated `[:^alpha:]` inside the brackets, and Unicode classes `\p{Greek}`, `\pL`
and `\P{Lu}`. Escapes are `\a`, `\f`, `\t`, `\n`, `\r`, `\v`, octal `\141`, hex `\x41` and
`\x{1F600}`, `\Q..\E` for literal text, and a backslash before any punctuation. A counted
repetition `{n,m}` is at most 1000. Lookarounds, backreferences and `\u` are not RE2. Matching is
over code points.

Errors are OPA's. A wrong operand type is `eval_type_error` in operand order
(`regex.split: operand 1 must be string but got number`), checked before the pattern is compiled.
A malformed pattern is `eval_builtin_error` carrying Go's parse error,
`regex.split: error parsing regexp: missing closing ]: `[`` — likewise `missing closing )`,
`unexpected )`, `missing argument to repetition operator`, `invalid nested repetition operator`,
`invalid character class range`, `invalid escape sequence`, `invalid or unsupported Perl syntax`
for `(?=`, `invalid repeat count`, and `trailing backslash at end of expression`. The pattern is
compiled even when the string is empty. Without strict builtin errors every one of these calls is
simply undefined.

L073-re2 is not landed yet, so this leaf does not use it: `src/builtins/regex-split.js` walks the
matches and `src/builtins/regex-split/` translates the RE2 pattern to a JavaScript `RegExp` in
unicode mode, rewriting the constructs above that differ, and matches with it.
