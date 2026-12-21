# L079-glob: glob.match, glob.quote_meta

OPA's glob builtins (topdown/glob.go), which compile the pattern with gobwas/glob v1.1.0 and match rune by rune:

- `glob.match(pattern, delimiters, match)` returns whether `match` is matched by `pattern`. `delimiters` is
  either null (no separators) or an array whose elements are strings of exactly one rune; an empty array means
  the default separator `.` (OPA's dotDelimiters).
- The pattern syntax: `*` matches a run of non-separator runes, `**` matches any run, `?` one non-separator
  rune, `[abc]`/`[!abc]`/`[a-c]` a character class (`!` right after `[` negates; a class is a set of characters
  or one range, not both), `{a,b}` alternatives (nestable, possibly empty), and `\c` the rune `c` literally.
  Consecutive wildcards collapse: a run containing `**` matches like `**`.
- Matching backtracks over wildcards and alternatives; `*` and `?` stop at a delimiter, `**` does not, and
  both wildcards can match the empty string.
- `glob.quote_meta(s)` escapes the meta runes `* ? \ [ ] { }` with a backslash (gobwas/glob's QuoteMeta).

A malformed pattern is eval_builtin_error `glob.match: glob: syntax error at <offset>: <reason>`. A wrong
delimiter argument is eval_type_error `glob.match: operand 2 must be one of {array, null} but got <type>`, and
an array element that is not a one-rune string is `glob.match: operand 2 must be array of strings but got array
containing <type>` (or the same with `rune` for the length check).

Tests: `node --test test/L079-glob.js`. Expected outcomes and messages follow OPA v1.23.0's source (v1/topdown)
and gobwas/glob v1.1.0 (MIT).
