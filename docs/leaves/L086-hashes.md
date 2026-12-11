# L086-hashes

`crypto.md5`, `crypto.sha1` and `crypto.sha256`: the digest of the string's UTF-8 bytes (Go's
`[]byte(string)`), answered as lowercase hex, as OPA v1.23.0 answers them. A non-string operand is the
usual builtin type error (`crypto.md5: operand 1 must be string but got number`), undefined when not
strict and thrown when strict.

No ready-made hash is available to a leaf, so MD5 (RFC 1321), SHA-1 and SHA-256 (FIPS 180-4) are written
out in plain JavaScript over `Uint8Array`, sharing the Merkle–Damgård padding (little-endian length for
MD5, big-endian for the SHAs). `digest(algorithm, bytes)` is exported for L087-hmac, which needs the raw
digest bytes under `'md5'`, `'sha1'` or `'sha256'`.
