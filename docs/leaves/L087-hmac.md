# L087-hmac

`crypto.hmac.md5`, `.sha1`, `.sha256` and `.sha512` take the message first and the key
second, hash the UTF-8 bytes of both as Go's `crypto/hmac` does (a key longer than the
hash's block — 64 bytes, 128 for SHA-512 — is hashed first), and answer the sum in
lowercase hex, as OPA v1.23.0 does. `crypto.hmac.equal` answers whether the two operand
strings' bytes are equal. The sums come from L086-hashes' exported `digest`; the
exported `hmac(algorithm, key, message)` returns the raw sum as a `Uint8Array` for
L089-jwt-hs. A wrong-typed operand throws OPA's `eval_type_error` at its position.
