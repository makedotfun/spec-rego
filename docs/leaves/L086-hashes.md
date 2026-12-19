# L086-hashes

`crypto.md5`, `crypto.sha1` and `crypto.sha256` in plain JavaScript: each hashes the operand string's UTF-8
bytes and answers the digest as lowercase hex, as OPA v1.23.0 does. The operand is declared `string` in the
catalogue, so a non-string literal is a compile-time `rego_type_error`; a non-string value from input or data
is an `eval_type_error` (`<name>: operand 1 must be string but got <type>`), undefined unless strict. No string
operand fails.

The three algorithms live in `src/builtins/hashes/` (`md5.js`, `sha1.js`, `sha256.js`, sharing the
Merkle-Damgard padding in `pad.js`), pure arithmetic modulo 2^32 with the standard constant tables written out.
`src/builtins/hashes.js` registers the builtins, encodes the operand as UTF-8 (a lone surrogate, which a Rego
string value does not hold, would encode as U+FFFD), and exports `digest(algorithm, bytes)` — algorithm
`'md5'`, `'sha1'` or `'sha256'`, bytes a `Uint8Array`, answer the raw digest `Uint8Array` — for L087-hmac.
