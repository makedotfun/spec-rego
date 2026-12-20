# L086-hashes

Implemented `crypto.md5`, `crypto.sha1` and `crypto.sha256` in plain JavaScript: the string operand is
encoded as UTF-8 (`src/builtins/hashes.js`), digested by RFC 1321 MD5 (`hashes/md5.js`) or FIPS 180-4
SHA-1/SHA-256 (`hashes/sha.js`) over the shared padding and word arithmetic in `hashes/words.js`, and
answered in lowercase hex. The shared export `digest(algorithm, bytes)` takes `'md5'`, `'sha1'` or
`'sha256'` and a `Uint8Array`, and returns the raw digest bytes for L087-hmac. A non-string operand throws
OPA's operand type error through `operandOf`.

- Public L086 examples: 0/3 before (not implemented), **3/3 after**.
- All 2,172 public examples run before and after: only the three L086 records changed, from
  not-implemented errors to results; no other record moved.
- Digests cross-checked against a reference implementation for random byte strings at the padding
  boundaries (55/56/57, 63/64/65, 119/120/121, 127/128/129 bytes) and longer inputs, and through `rego()`
  for empty, ASCII, multi-byte and astral-plane strings.
