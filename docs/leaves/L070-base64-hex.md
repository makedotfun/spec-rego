# L070-base64-hex: base64, base64url, hex

Go's `encoding/base64` and `encoding/hex` over the operand string's UTF-8 bytes, as OPA calls them.
`base64.encode` is the standard alphabet with padding, `base64url.encode` the URL alphabet with padding
and `base64url.encode_no_pad` without; `base64.decode` wants the padded standard form (carriage returns
and newlines ignored) and `base64.is_valid` answers whether it would decode; `base64url.decode` takes the
URL alphabet padded or not; `hex.encode`/`hex.decode` are lower-case hex. Malformed input throws
`eval_builtin_error` with Go's message (`illegal base64 data at input byte N`,
`encoding/hex: invalid byte: U+0067 'g'`, `encoding/hex: odd length hex string`); strict mode raises it,
non-strict mode leaves the call undefined. Decoded bytes become a string the way Go reads them: each
invalid UTF-8 byte is one U+FFFD. A non-string operand is `eval_type_error`. `base64UrlDecode(text)`
exports the bytes of a base64url text, padded or not, or null, for the JWT leaf.
