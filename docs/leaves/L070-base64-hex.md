# L070-base64-hex

`base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`, `base64url.encode_no_pad`,
`base64url.decode`, `hex.encode` and `hex.decode`, and the `base64UrlDecode(text)` export, in
`src/builtins/base64-hex.js`.

Go's `encoding/base64` and `encoding/hex` over the string's UTF-8 bytes: the standard alphabet with padding
for `base64.*`, the URL alphabet for `base64url.*` (`decode` accepting padded or raw), lowercase hex.
Decoded bytes are read as UTF-8 the Go way, each invalid byte becoming U+FFFD. Failures carry Go's messages
(`illegal base64 data at input byte <n>`, `encoding/hex: invalid byte: U+0067 'g'`). `base64UrlDecode`
answers the bytes as a `Uint8Array`, or null.
