# L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal

The five builtins as OPA v1.23.0's `topdown/crypto.go`: `crypto.hmac.<alg>(message, key)` — that
argument order — HMACs (RFC 2104) the message string's UTF-8 bytes under the key string's UTF-8
bytes and answers the MAC in lowercase hex; a key longer than the hash's block (64 bytes for MD5,
SHA-1 and SHA-256, 128 for SHA-512) is hashed first, then zero-padded and XORed with `0x36` /
`0x5c`. A non-string operand is an `eval_type_error` (`crypto.hmac.sha256: operand 2 must be
string but got number`), which strict mode raises and non-strict leaves undefined, as with every
builtin. Strings are well-formed values, so a lone surrogate escape has already read as U+FFFD
and MACs as that character's UTF-8 bytes, as Go's would.

`crypto.hmac.equal(mac1, mac2)` hex-decodes both operands as Go's `encoding/hex` does and
compares the decoded bytes: either case is accepted, so an uppercase MAC equals its lowercase
twin; different decoded lengths are simply `false`; and bad hex is an `eval_builtin_error` in
Go's words — `crypto.hmac.equal: encoding/hex: invalid byte: U+0067 'g'` (the byte quoted only
when Go's `unicode.IsPrint` holds for it, a quote or backslash escaped) or
`crypto.hmac.equal: encoding/hex: odd length hex string`, with an invalid byte anywhere,
including as the lone final byte of an odd-length string, reported before the odd-length error.
The first operand is decoded before the second, so its error wins when both are bad.

Judgement calls. The four hashes are implemented in this leaf's own file rather than imported
from L086-hashes: the leaf is self-contained, and SHA-512 (128-byte blocks, 64-bit words held in
masked `BigInt`s) is no other leaf's in any case. No constant table is written out — MD5's step
constants are `floor(abs(sin(i + 1)) * 2^32)` and the SHA initial values and round constants are
the fractional parts of square and cube roots of the first primes, computed exactly with a
`BigInt` integer root — so there is no large literal and no table to mistype; the RFC 2202/4231
vectors in the tests pin the generated values. The shared export `hmac(algorithm, key, message)`
takes raw `Uint8Array` key and message bytes (neither changed) and returns the raw MAC bytes for
`'md5'`, `'sha1'`, `'sha256'` and `'sha512'`, and also `'sha384'` — SHA-512's machinery with its
own initial values, truncated to 48 bytes — since L089-jwt-hs needs it for
`io.jwt.verify_hs384` and no builtin here exposes it; an unknown algorithm throws a plain
`Error`, as L086's `digest` does.
