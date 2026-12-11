# L002-lexer — The lexer

`tokenize(source)` returns `{tokens, comments}`. A token is `{type, value, text, start, end, line, col, nl}`:

- `type` is `keyword`, `ident`, `number`, `string`, `punct`, or `eof` (value `null`, last).
- `value` is the token's value: a keyword/ident/punct's text, a `RegoNumber` for a number, the decoded string for
  a string.
- `text` is the source slice.
- `nl` is true when a `\n` is skipped reaching the token (a lone `\r` does not set it; `\r\n` does, via the `\n`).

## Numbers

`1`, `1.5`, `1e3`, `1.5E-2`, 30-digit integers, `-0` (the leading `-` belongs to the `-` token). `.5` is read as
`0.5` (OPA accepts it, but its JSON form cannot be written, so no case shows a raw `.5`). A malformed number is
a `rego_parse_error`: a leading zero (`01`, `00`), a hex mark after a bare `0` (`0x10`), an unfinished exponent
(`1e`, `1e+`), a trailing dot (`1.` is two tokens, `1` and `.`, and the parser rejects it).

## Strings

`"..."` with escapes `\" \\ \/ \b \f \n \r \t \uXXXX`; a lone surrogate becomes U+FFFD; a surrogate pair becomes
the character. Raw strings `` `...` `` keep backslashes and allow newlines. A bad escape or an unterminated
string is a `rego_parse_error`.

## Comments

`#` runs to the end of the line. Comments are kept aside in `comments` as `{text, line, col}` (the text after
`#`).

## Keywords and punctuation

Keywords are `as contains default else every false if import in not null package some true with` (`and`/`or` are
idents unless the module enables them). Punctuation is longest first (`:= == != <= >= = < > + - * / % & | {} []
().,;:`). A character no rule takes is looked up in the registry's `lexeme` table; with no entry it is a
`rego_parse_error`. `$` is L036's lexeme and throws `spec_rego_not_implemented` when loaded through
`src/modules.js`.

## Files

- `src/lexer/lexer.js` — `tokenize`.
- `test/L002-lexer.js`.
