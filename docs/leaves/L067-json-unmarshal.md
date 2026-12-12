# L067-json-unmarshal

`json.unmarshal`, `json.is_valid`, Go's messages for a bad text.

OPA decodes with Go's `encoding/json` decoder (`UseNumber`): one `Decode`, so the first JSON value is the
answer and whatever follows it is unread. The text is judged first by a byte-for-byte port of Go's scanner
(`src/builtins/json-unmarshal/scanner.js`), which answers Go's message for a bad value (`invalid character
'x' looking for beginning of value`, `exceeded max depth` past 10,000 nesting), `EOF` when no value stands
there, `unexpected EOF` when the text ends inside one. The value itself is `core/json.js`'s `parseJSON`:
numbers keep their text, a repeated key's last value stands, a lone surrogate escape reads as U+FFFD.

A number past OPA's magnitude bound — order of magnitude beyond 10^30102, or its reciprocal's — is refused
with `number too big`, the guard that keeps `1e40000` from materialising; `1e400` and `1e30102` stand.

`json.is_valid` is Go's `json.Valid` over the same scanner. It answers `false` of a non-string operand,
where `json.unmarshal` raises the operand type error, as OPA's builtins do.

`unmarshal(name, text)` is exported for the leaves that decode JSON under their own name (io.jwt.decode):
it throws the `eval_builtin_error` of the builtin `name`.
