# L070-base64-hex

`base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`,
`base64url.encode_no_pad`, `base64url.decode`, `hex.encode` and `hex.decode` with OPA v1.23.0 /
Go `encoding/base64` and `encoding/hex` semantics over the string's UTF-8 bytes. The exported
`base64UrlDecode(text)` returns the decoded bytes (padded or not) or `null`, for the JWT leaves.

- Standard alphabet with padding for `base64.*`; URL alphabet for `base64url.*`, padded on
  `encode`, unpadded on `encode_no_pad`, and `decode` accepts either form.
- Decoding ignores CR and LF anywhere, as Go's does. Padding must complete the final quantum
  exactly (one `=` after three characters, two after two); an unpadded final quantum in the
  standard form is an error, as is a raw final quantum of one character.
- Decoded bytes read as UTF-8 with U+FFFD for invalid sequences.
- Errors are `eval_builtin_error` with Go's messages: `illegal base64 data at input byte N`
  (N the offending character, or the first byte of a short final quantum),
  `encoding/hex: invalid byte: U+0067 'g'` (an invalid byte anywhere beats odd length), and
  `encoding/hex: odd length hex string`.
- `base64.is_valid` is whether the padded standard decoder accepts the string; a non-string is
  the operand type error.

Risks: Go's corrupt-input offset when CR/LF precede the bad byte (counted as written here) and
for exotic padding placements is reconstructed, not verified against OPA directly; invalid
UTF-8 is normalised to U+FFFD in the string rather than kept as raw bytes.
