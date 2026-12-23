# L086-hashes: crypto.md5, crypto.sha1, crypto.sha256

The three builtins are OPA v1.23.0's (`v1/topdown/crypto.go`) over Go's `crypto/md5`,
`crypto/sha1` and `crypto/sha256`: each hashes the operand string's bytes — its UTF-8
encoding, a lone surrogate encoding as U+FFFD as Go's encoding of a replacement rune does —
and answers the digest in lowercase hex. A non-string operand is the usual `eval_type_error`
naming operand 1 (`crypto.md5: operand 1 must be string but got number`).

The digests are computed in plain JavaScript from their specifications (RFC 1321 for MD5,
FIPS 180-4 for SHA-1 and SHA-256): 64-byte blocks, the `0x80`-and-zeros padding with the
message's bit length in the final eight bytes (little-endian for MD5, big-endian for the
SHAs), all arithmetic modulo 2^32. MD5's step constants are `floor(abs(sin(i + 1)) * 2^32)`;
SHA-256's round constants and initial state are the fractional parts of the cube roots of
the first 64 primes and the square roots of the first 8, times 2^32.

Export for the leaves below: `digest(algorithm, bytes)` is the digest of `bytes` (a
`Uint8Array` or an array of byte values) under `'md5'`, `'sha1'` or `'sha256'`, as a
`Uint8Array` — what L087-hmac builds on. Any other algorithm name is an internal error.

Tests: `test/L086-hashes.js` (expected outcomes are OPA v1.23.0's).
