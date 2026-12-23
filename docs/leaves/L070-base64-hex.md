# L070-base64-hex: base64, base64url, hex

Go's `encoding/base64` (standard and URL alphabets, neither strict) and `encoding/hex`, as OPA
v1.23.0 calls them. Strings are their UTF-8 bytes; decoded bytes read back with each ill-formed byte
as one U+FFFD, as Go ranges over a string. Decoding ignores `\r` and `\n` and refuses the rest as
`illegal base64 data at input byte N` at Go's offset. `base64.is_valid` answers `false` for a
non-string too. `base64url.decode` repairs missing padding by length first (a length 1 mod 4 without
a trailing `=` is `illegal base64url string: <string>`). `hex.encode` writes lowercase; `hex.decode`
takes either case and refuses as `encoding/hex: invalid byte: U+0067 'g'` or
`encoding/hex: odd length hex string`. Exports `base64UrlDecode(text)` (bytes, or null) for the JWT
leaf.

Tests: `test/L070-base64-hex.js` (expected outcomes are OPA v1.23.0's).
