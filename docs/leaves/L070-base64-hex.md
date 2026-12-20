# L070-base64-hex

`base64.encode`, `base64.decode`, `base64.is_valid`, `base64url.encode`, `base64url.encode_no_pad`,
`base64url.decode`, `hex.encode`, `hex.decode`.

OPA's eight are Go's `encoding/base64` (`StdEncoding`, `URLEncoding`, `RawURLEncoding`) and `encoding/hex`
over the string's UTF-8 bytes. Decoding follows Go's `decodeQuantum`: carriage returns and newlines are
skipped anywhere, padding only closes the final quantum (two data characters take `==`, three take `=`, a
newline may stand between the two `=`), data after padding is corrupt, and a padded encoding refuses a short
final quantum. A refusal is Go's `CorruptInputError`, `illegal base64 data at input byte N`, with `N` a byte
offset into the UTF-8 bytes: the offending byte itself, the start of an incomplete final quantum, the
input's length when a second `=` never comes, or the first byte after the padding. Neither encoding is
Strict: spare bits in the last data character are ignored, so `Zh==` decodes as `f`.

`base64.is_valid` is `StdEncoding`'s verdict alone: unpadded or URL-alphabet text is invalid there, however
well-formed. `base64url.decode` takes the text padded or not: with an `=` anywhere the padded reading (and
its error) stands, without one the raw reading does.

`hex.encode` writes lowercase. `hex.decode` reads pairs; the first non-hex byte is Go's `InvalidByteError`,
`encoding/hex: invalid byte: U+0067 'g'` (the `%#U` form: the code point, and the quoted character when Go
prints it), checked pair by pair and, for a trailing single character, before the odd-length refusal
`encoding/hex: odd length hex string`.

A decoded byte string becomes a string as Go's JSON output reads it: valid UTF-8 sequences keep their rune,
every other byte reads as one U+FFFD (Go's `DecodeRune` refusal, one byte at a time), which is also how
`count` and the other string builtins then see it.
