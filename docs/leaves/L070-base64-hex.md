# L070-base64-hex

`base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`, `base64url.encode_no_pad`,
`base64url.decode`, `hex.encode` and `hex.decode` over the UTF-8 bytes of strings, as OPA v1.23.0 does
(Go `encoding/base64` StdEncoding/URLEncoding/RawURLEncoding and `encoding/hex`).

- Decoding ignores carriage returns and newlines, refuses misplaced padding and trailing garbage, and
  reports Go's `illegal base64 data at input byte <offset>`.
- `base64url.decode` supplies missing padding (RFC 7515 Appendix C); a length of 1 mod 4 with no trailing
  `=` is `illegal base64url string: <input>`.
- `base64.is_valid` is false of a non-string as well as of malformed text.
- Hex is lower-case; decode errors are Go's `encoding/hex: odd length hex string` and
  `encoding/hex: invalid byte: %#U`.
- Exports `base64UrlDecode(text)`: the decoded bytes (`Uint8Array`), padded or not, or `null`.
