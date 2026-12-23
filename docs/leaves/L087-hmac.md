# L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal

The five builtins are OPA v1.23.0's (`v1/topdown/crypto.go`) over Go's `crypto/hmac`:
`crypto.hmac.<algorithm>(message, key)` — the message is operand 1, the key operand 2 —
answers the HMAC (RFC 2104) of the message string's bytes under the key string's bytes, in
lowercase hex. A string's bytes are its UTF-8 encoding, a lone surrogate encoding as U+FFFD
as Go's encoding of a replacement rune does. `crypto.hmac.equal(mac1, mac2)` is Go's
`hmac.Equal` over the two strings' bytes: true only when the byte lengths match and every
byte matches. A non-string operand is the usual `eval_type_error` naming its position
(`crypto.hmac.md5: operand 2 must be string but got number`).

MD5, SHA-1 and SHA-256 come from L086-hashes' `digest` export; this leaf depends on that
leaf landing. SHA-512 is computed here in plain JavaScript from FIPS 180-4: 128-byte blocks,
64-bit words held in BigInts, the `0x80`-and-zeros padding with the message's bit length in
the final sixteen bytes, big-endian. Its round constants and initial state are derived from
the primes exactly as the standard defines them — fractional parts of the cube roots of the
first 80 primes and the square roots of the first 8, times 2^64 — by exact integer roots
(Newton's method on BigInts), so no constant table is transcribed. A key longer than the
algorithm's block (64 bytes for MD5, SHA-1 and SHA-256, 128 for SHA-512) is hashed first,
then zero-padded to the block, per RFC 2104.

Export for the leaves below: `hmac(algorithm, key, message)` is the HMAC of the bytes
`message` under `key` (each a `Uint8Array` or an array of byte values), as a `Uint8Array`.
`algorithm` is `'md5'`, `'sha1'`, `'sha256'`, `'sha384'` or `'sha512'` — SHA-384 (the
SHA-512 compression under its own initial state, truncated to 48 bytes) is included for
L089-jwt-hs's `io.jwt.verify_hs384`, though no builtin here exposes it. Any other algorithm
name is an internal error.

Tests: `test/L087-hmac.js` (expected outcomes are OPA v1.23.0's; the byte-level vectors are
RFC 2202's and RFC 4231's).
