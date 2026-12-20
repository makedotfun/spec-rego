# L079-glob: `glob.match`, `glob.quote_meta`

Implements `glob.match(pattern, delimiters, match)` and `glob.quote_meta(pattern)` matching OPA v1.23.0,
which compiles the pattern with gobwas/glob. Matching is over Unicode code points (Go runes) and must
cover the whole string.

## Semantics

- **Pattern terms**: `*` is any run (possibly empty) of non-delimiter characters; `**` is any run of
  characters, delimiters included, and is not a globstar (`a/**/b` does not match `a/b`, `**/x` does not
  match `x`); a longer star run is `**` followed by `*` and so on. `?` is exactly one non-delimiter
  character. `\c` is the literal character `c`; a trailing `\` is dropped, and an unterminated `{` is
  closed by the end of the pattern, as gobwas accepts both.
- **Character classes**: `[abc]` / `[!abc]` is a list, `[a-z]` / `[!a-z]` a range, and a class is one or
  the other, never both: only a class of exactly `lo '-' hi` with an unescaped `-` is a range, so
  `[a-zA-Z]` is the list `{a, -, z, A, Z}` and `[a0-9]` does not match `5`. A `-` anywhere else in a
  list is a literal (`[-a]`, `[a-]`), `^` is an ordinary list member, and `\c` inside a class is the
  literal `c` (`[\]]`, `[\\]`, `[a\-z]`). Classes are not limited by the delimiters: `[.]` and `[!a]`
  both match a `.` delimiter. A reversed range (`[z-a]`) and an empty class (`[]`, `[!]`) are syntax
  errors.
- **Alternatives**: `{p,q}` matches any one of its comma-separated alternatives, each a pattern;
  alternatives may be empty (`{}`, `{,}`, `a{,b}c`) and may nest. A `,` outside braces is a literal, as
  are `]`, `!` and `-` outside a class; a stray `}` is a syntax error.
- **Delimiters**: `null` means no delimiter (`*` and `?` cross everything), `[]` means the default
  `['.']`, and otherwise every element must be a single-character string. Several delimiters may be
  given; `*` and `?` cross none of them.
- **`glob.quote_meta`** backslash-escapes exactly the meta characters `* ? [ ] { }` and `\` itself, so
  the result used as a pattern matches the argument literally.

## Errors

Operands are checked in order, in OPA's words: operand 1 and 3 must be `string`, operand 2 must be
`one of {null, array}`, its elements strings (`array of strings but got array containing <type>`), and
each delimiter a single character (`operand 2 must be array of single-character strings`); all are
`eval_type_error`. A malformed pattern is `eval_builtin_error`: an unclosed `[` is
`glob.match: unexpected end of input`, an empty class, a stray `}` or a reversed range is
`glob.match: unexpected token <char>`. As with every builtin, an error is fatal only under
`--strict-builtin-errors`; otherwise the call is undefined.

## Implementation

The pattern is parsed with an explicit stack for `{` nesting (no call-stack limit on nested
alternatives), compiled to a small NFA — epsilon moves for `*`/`**` and alternatives, one transition
per literal, `?` or class — and matched by simulating the set of live states over the string's code
points. The cost is linear in the string for a fixed pattern, so star- and alternative-heavy patterns
cannot backtrack exponentially.
