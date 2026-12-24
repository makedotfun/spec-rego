# L070-base64-hex

`base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`, `base64url.encode_no_pad`,
`base64url.decode`, `hex.encode`, `hex.decode`; exports `base64UrlDecode(text)`.

OPA's eight are Go's `encoding/base64` (`StdEncoding`, `URLEncoding`, `RawURLEncoding`) and `encoding/hex`
over the string's UTF-8 bytes. Decoding follows Go's `decodeQuantum`: CR and LF are skipped anywhere,
padding is required by the padded encodings and refused by the raw one, trailing padding bits are not
checked, and a failure is `illegal base64 data at input byte <n>` with Go's offset. `base64url.decode`
takes the text with or without padding the way OPA does it: `=` is appended until the byte length is a
multiple of four, then `URLEncoding` reads the result. `base64.is_valid` is OPA's: the byte length must be
a multiple of four and `StdEncoding` must decode the text.

A decoded byte string becomes a string the way Go reads it: each invalid UTF-8 byte is one U+FFFD
(`utf8.DecodeRune`'s acceptance ranges). `hex.decode` fails in Go's words: `encoding/hex: invalid byte:
U+0067 'g'`, or `encoding/hex: odd length hex string`. `base64UrlDecode(text)` answers the decoded bytes
as a `Uint8Array`, padded or not, or `null`.
