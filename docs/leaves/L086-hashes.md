# L086-hashes

`crypto.md5`, `crypto.sha1`, `crypto.sha256`, and the exported `digest(algorithm, bytes)`.

Each builtin takes one string and answers its digest as lowercase hex. OPA hashes the string's UTF-8
bytes (Go's `[]byte(s)`) and prints the sum with `%x`, so `crypto.md5("lorem ipsum")` is
`80a751fde577028640c419000e33eba6`, and the empty string hashes as the empty message does. A Rego string
is well-formed: a lone surrogate in JSON or Rego source has already read as U+FFFD, as Go's decoder
reads it, and the UTF-8 encoder here maps one to U+FFFD too, so the hashed bytes are Go's either way —
`é` hashes as the bytes `c3 a9`, an astral character as its four bytes.

The digests are written out by hand in plain JavaScript under `src/builtins/hashes/` — MD5 (RFC 1321),
SHA-1 and SHA-256 (FIPS 180-4) — since the host's hash global is banned by the quality gate. The three
share their block plumbing (`common.js`): the `0x80` padding byte, zeros, and the 64-bit bit length
last, little-endian for MD5 and big-endian for the SHAs, which is also each one's word order. A message
of 55 bytes still fits one 64-byte block with its length; 56 bytes spill into a second.

`digest(algorithm, bytes)` is exported for L087-hmac: `algorithm` is `'md5'`, `'sha1'` or `'sha256'`,
`bytes` a `Uint8Array`, and the answer the raw digest as a `Uint8Array` (16, 20 or 32 bytes). Another
algorithm name is a wiring bug and throws an `InternalError`.

A non-string operand is the catalogue's type error: `rego_type_error` when the compiler knows the type,
`eval_type_error` (`crypto.md5: operand 1 must be string but got number`) at evaluation, undefined
without `--strict-builtin-errors`.
