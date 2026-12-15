# L086-hashes: crypto.md5, crypto.sha1, crypto.sha256

The three hash builtins in plain JavaScript, as OPA v1.23.0's `topdown/crypto.go`: the operand must be a
string (anything else is an `eval_type_error`, `crypto.md5: operand 1 must be string but got number` and
its kin), its UTF-8 bytes are hashed, and the digest is answered in lowercase hex. MD5 is RFC 1321,
SHA-1 and SHA-256 are FIPS 180-4: 64-byte blocks, Merkle–Damgård padding (a `0x80` byte, zeros, the bit
length last — little-endian words and length for MD5, big-endian for the SHAs), all arithmetic modulo
2^32. Strings are well-formed values, so a lone surrogate escape has already read as U+FFFD and hashes
as that character's UTF-8 bytes, as Go's would. The shared export `digest(algorithm, bytes)` takes
`'md5'`, `'sha1'` or `'sha256'` and a `Uint8Array` and returns the raw digest bytes (16, 20 or 32),
without changing its input; L087-hmac builds on it.
