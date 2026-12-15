# L078-regex-globs: regex.globs_match

`regex.globs_match(glob1, glob2)`, as OPA v1.23.0's builtin over yashtewari/glob-intersection's `NonEmpty`
(v0.2.0, the version OPA pins; Apache-2.0). It answers whether the intersection of the two patterns matches a
non-empty set of non-empty strings, and it keeps the library's algorithm and quirks exactly, because OPA's answers
carry them.

Only `.`, `*`, `+`, `[`, `-`, `]` and `\` are special. `.` is any character, a newline included; `*` and `+`
repeat the token before them zero-or-more and one-or-more times; `[...]` is a set of characters and `lo-hi` ranges
inside it; `\c` is the literal `c`, inside a set as well as outside. Everything else — `?`, `(`, `)`, `|`, `^`,
`$`, `{`, `}` — is a literal, so `a?c` matches only `a?c` and `[^a]` is the set of `^` and `a`: there is no
negation. Both patterns are anchored at both ends, and matching is over code points, ranges included
(`[α-ω]` contains `λ`).

The quirks, all the library's:

- Two empty patterns match: `regex.globs_match("", "")` is `true`, while `""` against `".*"` is `false`.
- `[]` is the empty set, and an empty set matches a `.`: `[]` against `.` is `true`, while `[]` against `[]` and
  against `a` is `false`.
- A `-` in a set must have a character before it and a non-special character after it. `[-a]`, `[a-]`, `[a--]` and
  `[a-z-0]` are errors, not a literal hyphen; write `[\--0]` for the range from `-` to `0`.
- A run of equal flagged tokens collapses to one, `+` winning: `a*a+`, `a+a*` and `a+a+` behave as `a+`.
- Only an empty intersection is `false` in the usual way: `[a-z]+` against `[0-9]*` and `a*` against `b*` share
  no non-empty string, so both are `false`.

Errors are OPA's. A wrong operand type is `eval_type_error` in operand order
(`regex.globs_match: operand 1 must be string but got number`), checked before either pattern is read. A malformed
pattern is `eval_builtin_error` carrying the library's message,
`regex.globs_match: input:<pattern>, pos:<index>, <reason>: the input provided is invalid`, where `pos` counts code
points and is the index just past the character at fault, except for a trailing backslash, where it is the
backslash's own index. The reasons are `set-close ']' with no preceding '['`, `flag '<flag>' must be preceded by a
non-flag` (a leading flag, or a second one as in `a++`), `input ends with a \ (escape) character`,
`found [ without matching ]`, `range character '-' must be preceded by a Unicode character`,
`range character '-' must be followed by a Unicode character`,
`range character '-' cannot be followed by a special symbol`, and
`range is out of order: '<hi>' comes before '<lo>' in Unicode`. The first pattern is read before the second, so
its error is the one reported when both are malformed. Without strict builtin errors every one of these calls is
simply undefined.

The intersection walk is the library's — trim the matching unflagged prefix and suffix, then gobble flagged tokens
from the other pattern — memoised on the token indices, so patterns with many flags stay polynomial where the
library is exponential, with the same answers.
