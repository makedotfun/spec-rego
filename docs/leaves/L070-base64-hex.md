# L070-base64-hex

`base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`, `base64url.encode_no_pad`,
`base64url.decode`, `hex.encode` and `hex.decode` in `src/builtins/base64-hex.js`, as OPA v1.23.0's
Go `encoding/base64` and `encoding/hex` over the string's UTF-8 bytes. The file also exports
`base64UrlDecode(text)` for L088-jwt-decode: the bytes of padded or unpadded base64url text, or null.

- `base64.encode` is StdEncoding (padded, `+` and `/`); `base64url.encode` is URLEncoding (padded,
  `-` and `_`); `base64url.encode_no_pad` is RawURLEncoding. `base64url.decode` tries URLEncoding
  then RawURLEncoding, so both forms read; when both fail the error is the raw attempt's.
- A decoder skips `\r` and `\n` and nothing else (a space is bad data). Bad data is
  `eval_builtin_error` `<name>: illegal base64 data at input byte <n>`, `n` the byte offset in the
  operand: an unknown byte at itself, data after the closing padding at its first byte, and a final
  quantum short of its padded form (or a lone symbol unpadded) at its first byte. Non-zero padding
  bits are accepted, as Go's non-strict decoder accepts them.
- `base64.is_valid` is false at once when the operand's byte length is no multiple of four
  (`"abc"`, `"aGVsbG8"`), else whether StdEncoding decodes it.
- `hex.encode` is lowercase hex; `hex.decode` takes either case. A bad digit is
  `hex.decode: encoding/hex: invalid byte: U+0067 'g'`; an odd length with every pair sound is
  `hex.decode: encoding/hex: odd length hex string`.
- Decoded bytes read back as text the Go way: each byte that starts no well-formed UTF-8 sequence
  is one U+FFFD, so `count(base64.decode("/w=="))` is 1.
- A non-string operand is `eval_type_error` `<name>: operand 1 must be string but got <type>`.
  Errors are always thrown; loose, the evaluator leaves the call undefined, strict, it reports the
  error.
