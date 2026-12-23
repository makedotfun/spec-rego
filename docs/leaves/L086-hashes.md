# L086-hashes

`crypto.md5`, `crypto.sha1`, `crypto.sha256`, and the export `digest(algorithm, bytes)`.

OPA's three hash the string operand's bytes and answer the digest as lowercase hex: Go's `crypto/md5`,
`crypto/sha1` and `crypto/sha256` over `[]byte(string)`, written with `%x`. A Rego string here is
well-formed (the JSON reader and the lexer both read a lone surrogate escape as U+FFFD, as Go's decoder
does), so its bytes are its UTF-8 encoding, code point by code point, astral characters included; the
encoder still writes a lone surrogate as U+FFFD should one ever reach it.

The digests are written from the public specifications, in plain JavaScript: MD5 from RFC 1321
(`src/builtins/hashes/md5.js`), SHA-1 and SHA-256 from FIPS 180-4 (`hashes/sha1.js`, `hashes/sha256.js`).
All three pad to 64-byte blocks with a 1 bit, zero bits and the 64-bit bit length — little-endian for MD5,
big-endian for the SHAs — which `hashes/blocks.js` holds once. Arithmetic is modulo 2^32 throughout:
JavaScript's bitwise operators work on signed 32-bit integers, and a sum of a few such words is exact in a
double before a rotation or `| 0` truncates it back.

`digest(algorithm, bytes)` is the raw digest as a `Uint8Array`, for `algorithm` one of `'md5'`, `'sha1'`
or `'sha256'` and `bytes` a `Uint8Array` of any content, not only UTF-8 — the export L087-hmac builds on.
Any other algorithm throws `InternalError`: it is a wiring bug of this program, never an answer of OPA's.

A non-string operand is the catalogue's type error: `rego_type_error`
(`crypto.md5: invalid argument(s)`) when the compiler knows the type, `eval_type_error`
(`crypto.md5: operand 1 must be string but got number`) at evaluation, and undefined without
`--strict-builtin-errors`. An undefined operand leaves the call undefined, strict or not.
