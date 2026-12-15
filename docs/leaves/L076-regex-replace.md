# L076-regex-replace

`regex.replace(string, pattern, replacement)` — Go `regexp.ReplaceAllString` with
`regexp.Expand` `$` expansion: `$1`/`${1}` by number, `$name`/`${name}` by name,
`$0` whole match, `$$` literal dollar, longest-name rule (`$1bar` is group
`1bar`, hence empty; `${1}bar` works), unknown/unmatched groups empty, a `$`
with no name after it literal. Empty matches are replaced between characters
and at both ends, advancing one code point, skipping an empty match abutting
the previous match.

Parent L073-re2 has not landed, so the pattern is compiled by a self-contained
RE2-to-JavaScript translation under `src/builtins/regex-replace/` (groups and
names preserved in source order, flags i/m/s/U/x, POSIX classes, ASCII Perl
classes, `\p`/`\P`, `\A \z \b \B`, `\Q…\E`, JS `v` flag). Bad patterns are
builtin errors in Go `regexp/syntax` wording. Matching is JS backtracking, not
RE2's automaton.

Risks: Go error excerpts may differ in strict cases; pathological patterns can
be slow; Unicode case-folding under `(?i)` may differ slightly from Go.
