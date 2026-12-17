# L070-base64-hex: Base64 and hex

`base64.encode` / `.decode` / `.is_valid`, `base64url.encode` / `.encode_no_pad` / `.decode` and
`hex.encode` / `.decode`, as OPA v1.23.0's `topdown/encoding.go` over Go's `encoding/base64` and
`encoding/hex`. A string is its UTF-8 bytes in both directions; decoded bytes that are not well-formed
UTF-8 read back with one U+FFFD per invalid byte, as Go ranges over the string. `base64` is the standard
alphabet with padding, `base64url.encode` the URL alphabet with padding and `.encode_no_pad` without;
`base64url.decode` accepts either form, trying the raw form first and then the padded, so its error offset
is the padded form's. The decoder is Go's: CR and LF are ignored anywhere (between the two `=` of a pair
included), padding only closes the final quantum, trailing bits are not checked, and a failure is
`illegal base64 data at input byte N` with N a byte offset in the input. `base64.is_valid` is whether the
standard padded decoding succeeds, answering false rather than erroring. Hex is lower-case, accepts either
case, and fails with Go's `encoding/hex: invalid byte: U+0067 'g'` or `encoding/hex: odd length hex
string`. The codec is written out by hand in `src/builtins/base64-hex.js`, which also exports
`base64UrlDecode(text)` — the decoded bytes as a `Uint8Array`, or `null` — for the JWT leaf.
