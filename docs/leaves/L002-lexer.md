# L002-lexer — the lexer

`src/lexer/lexer.js` exports `tokenize(text)`, which returns `{tokens, comments}`.

A token is `{type, value, text, start, end, line, col, nl}`: `nl` is true when a newline comes between it and the token before it. The types are `punct`, `keyword`, `ident`, `number` (a `RegoNumber` of the exact text), `string`, `template`, and `eof` (one, last, value `null`).

Numbers are the longest valid decimal (`1.2e3`); a letter or `_` right after one is an illegal number format. Strings take the escapes `\" \\ \/ \b \f \n \r \t \uXXXX` (a surrogate pair combined, a lone surrogate well-formed); raw strings take no escapes and may span lines. Comments (`#` to end of line) are kept aside as `{text, line, col}`, the text including the `#`.

A character no rule takes is looked up in the registry's `lexeme` table (`$` is L036-interpolation's template strings); with no entry it is a `rego_parse_error`. The scanner handed to a lexeme is `{text, pos, line, col, peek(), next(), eof()}`.
