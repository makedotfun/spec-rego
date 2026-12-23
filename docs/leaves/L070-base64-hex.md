# L070-base64-hex: `base64.*`, `base64url.*`, `hex.*`

Implements `base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`,
`base64url.encode_no_pad`, `base64url.decode`, `hex.encode` and `hex.decode`, and exports
`base64UrlDecode(text)` for the JWT leaves, matching OPA v1.23.0 (`v1/topdown/encoding.go`)
over Go's `encoding/base64` and `encoding/hex`.

## Semantics

- Strings are their UTF-8 bytes. A lone surrogate encodes as U+FFFD; decoded bytes that are
  not valid UTF-8 become one U+FFFD per bad byte, as Go's `utf8.DecodeRune` reports them
  (no overlong forms, no surrogates, nothing past U+10FFFF).
- `base64.encode` is Go's `StdEncoding` (padded, `+` and `/`). `base64.decode` ignores only
  CR and LF, requires padding to complete the last quantum and end the text, and otherwise
  fails with `eval_builtin_error: base64.decode: illegal base64 data at input byte <n>`.
  `base64.is_valid` is the same decode as a boolean.
- `base64url.encode` is Go's `URLEncoding` (padded, `-` and `_`), `.encode_no_pad` the
  `RawURLEncoding`, and `.decode` accepts the text with or without padding (OPA pads it
  before decoding). `base64UrlDecode` returns the bytes as a `Uint8Array`, or `null`.
- `hex.encode` is lowercase. `hex.decode` takes either case and fails with Go's messages:
  `encoding/hex: odd length hex string`, or `encoding/hex: invalid byte: U+0067 'g'`.
- Every operand is checked as `string` first (`<name>: operand 1 must be string but got <type>`).
