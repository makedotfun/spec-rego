# L077-regex-template: `regex.template_match`

Implements `regex.template_match(template, value, delimiter_start, delimiter_end)` matching OPA v1.23.0
(`v1/topdown/regex.go` `builtinRegexMatchTemplate`, `v1/topdown/regex_template.go`, the latter forked from
gorilla/mux). The placeholder and full-pattern compilations are L073-re2's `compileRegex`.

## Semantics

- All four operands must be strings, checked in order (`regex.template_match: operand <n> must be string
  but got <type>`).
- Each delimiter must be exactly one **byte** long, as Go's `len` counts: a non-ASCII delimiter is refused
  with its UTF-8 byte length (`start delimiter has to be exactly one character long but is <n> long`).
  OPA's end-delimiter message names the start delimiter's length, which is always 1 by then; that wording
  is kept letter for letter.
- The template is literal text with delimited regular expressions inside it. Delimiters nest by level, so a
  placeholder may contain balanced delimiter pairs (`{[0-9]{2,10}}`); unbalanced delimiters fail with
  `unbalanced braces in "<template>"` (Go-quoted). The same byte as both delimiters can never close.
- The generated pattern is `^` + `regexp.QuoteMeta(literal)` + `(` + placeholder + `)` + ... +
  `QuoteMeta(tail)` + `$`, so literal text matches itself and the whole value must match. Each placeholder
  is first validated on its own as `^` + placeholder + `$`, so a bad placeholder reports that anchored
  parse error; a pattern that only fails whole reports the generated pattern's. Both are Go's RE2 parse
  messages, reported under this builtin's name.
- Returns whether the value matches the generated pattern.

## Tests

`test/L077-regex-template.test.js` runs the two public examples (`examples/L077-regex-template.json`) plus
placeholder, quoting, anchoring, operand, delimiter-length, unbalanced-delimiter and bad-placeholder cases.
The matching cases need L073-re2 landed; the error cases before compilation hold either way.
