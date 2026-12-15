# L074-regex-find: Finding matches

`regex.find_n(pattern, string, n)` and `regex.find_all_string_submatch_n(pattern, string, n)`, as OPA
v1.23.0's builtins over Go's regexp (RE2 syntax, leftmost-first matching).

`find_n` is the successive non-overlapping matches of `pattern` in `string`, in order:
`regex.find_n("a.", "paranormal", -1)` is `["ar", "an", "al"]`. `find_all_string_submatch_n` is the same
walk with each match followed by its capture groups, an unmatched group reading as `""`, so
`regex.find_all_string_submatch_n("a(x*)b", "-ab-axb-", -1)` is `[["ab", ""], ["axb", "x"]]`, and a
pattern with no groups gives one-element rows. Named captures, `(?P<name>..)` and `(?<name>..)`, are
ordinary groups here (the names are not returned, and a name may repeat).

`n` bounds how many matches are returned: `0` is `[]`, a positive `n` at most that many, and a negative
`n` (or one past the integer range) all of them. No match at all is `[]`, never null. The walk is Go's
`allMatches`: an empty match is taken and the search then advances one code point from where it started,
and an empty match at the end of the previous match is passed over. So `regex.find_n("b*", "ab", -1)` is
`["", "b"]`, `regex.find_n("a*", "baaab", -1)` is `["", "aaa", ""]`, and `regex.find_n("^.*$", "abc", -1)`
is `["abc"]` with no trailing empty match.

The pattern is RE2's: alternation prefers the earlier branch, quantifiers are greedy unless lazy (`a+?`)
or the `U` flag swaps them, `i` folds case, `m` makes `^` and `$` line anchors (otherwise they are the
ends of the text, like `\A` and `\z`), and `s` lets `.` match a newline (otherwise it matches any code
point but `\n`). Flags scope as RE2 scopes them: `(?i:..)` to its group, a bare `(?i)` to the rest of
the enclosing group, alternatives after it included, and `(?-i)` turns a flag back off. Character
classes take ranges, negation, a literal `]` first, the Perl classes `\d`, `\s` (Go's ASCII set
`[\t\n\f\r ]`, without `\v`) and `\w` with their capitals, POSIX classes `[:alpha:]` and negated
`[:^alpha:]` inside the brackets, and Unicode classes `\p{Greek}`, `\pL` and `\P{Lu}`. Escapes are
`\a`, `\f`, `\t`, `\n`, `\r`, `\v`, octal `\141`, hex `\x41` and `\x{1F600}`, `\Q..\E` for literal text,
and a backslash before any punctuation. A counted repetition `{n,m}` is at most 1000. Lookarounds,
backreferences and `\u` are not RE2. Matching is over code points.

Errors are OPA's. A wrong operand type is `eval_type_error` in operand order
(`regex.find_n: operand 1 must be string but got number`); the count must be an integer number, so `1.5`
is `regex.find_n: operand 3 must be integer number but got floating-point number` while `2.0` is fine.
A malformed pattern is `eval_builtin_error` carrying Go's parse error,
`regex.find_n: error parsing regexp: missing closing ]: \`[\`` — likewise `missing closing )`,
`unexpected )`, `missing argument to repetition operator`, `invalid nested repetition operator`,
`invalid character class range`, `invalid escape sequence`, `invalid or unsupported Perl syntax` for
`(?=`, `invalid repeat count`, and `trailing backslash at end of expression`. The pattern is compiled
before the count is honoured, so a bad pattern with `n` of `0` still fails. Without strict builtin
errors every one of these calls is simply undefined.

L073-re2 is not landed yet, so this leaf does not use it: `src/builtins/regex-find.js` walks the matches
and `src/builtins/regex-find/` translates the RE2 pattern to a JavaScript `RegExp` in unicode mode,
rewriting the constructs above that differ, and matches with it.
