# L070-base64-hex

`base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`, `base64url.encode_no_pad`,
`base64url.decode`, `hex.encode` and `hex.decode` in `src/builtins/base64-hex.js`, as OPA v1.23.0's
Go `encoding/base64` and `encoding/hex` over the string's UTF-8 bytes. The file also exports
`base64UrlDecode(text)` for L088-jwt-decode: the bytes of OPA's base64url decoding of the text, or null.

- `base64.encode` is StdEncoding (padded, `+` and `/`); `base64url.encode` is URLEncoding (padded,
  `-` and `_`); `base64url.encode_no_pad` is RawURLEncoding. `base64url.decode` is OPA's own: text
  not ending in `=` is padded by its byte length modulo four (2: `==`, 3: `=`, 1: the error
  `base64url.decode: illegal base64url string: <text>`), then URLEncoding decodes it, so a trailing
  newline is an error and newlines inside unpadded text make the padded form short.
- A decoder skips `\r` and `\n` and nothing else (a space is bad data). Bad data is
  `eval_builtin_error` `<name>: illegal base64 data at input byte <n>` with Go decodeQuantum's
  offsets: an unknown byte or misplaced `=` at itself, data after the closing padding at its first
  byte, an incomplete final quantum at `len - <its symbol count>`, and a two-symbol quantum's lone
  `=` at the end of the input (or just before the byte that is no second `=`). Non-zero padding
  bits are accepted, as Go's non-strict decoder accepts them.
- `base64.is_valid` is whether StdEncoding decodes the operand (newlines and all), and false for a
  non-string operand.
- `hex.encode` is lowercase hex; `hex.decode` takes either case. A bad digit is
  `hex.decode: encoding/hex: invalid byte: U+0067 'g'` (Go's `%#U`, so a Latin-1 byte is quoted
  too); an odd length is checked for a bad last digit first, else
  `hex.decode: encoding/hex: odd length hex string`.
- Decoded bytes read back as text the Go way: each byte that starts no well-formed UTF-8 sequence
  is one U+FFFD, so `count(base64.decode("/w=="))` is 1.
- A non-string operand (except `base64.is_valid`'s) is `eval_type_error`
  `<name>: operand 1 must be string but got <type>`. Errors are always thrown; loose, the
  evaluator leaves the call undefined, strict, it reports the error.
