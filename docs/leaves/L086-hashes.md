# L086-hashes: crypto.md5, crypto.sha1, crypto.sha256

`crypto.md5(x)`, `crypto.sha1(x)` and `crypto.sha256(x)` hash the string's UTF-8 bytes and answer the
digest as lower-case hex, as OPA v1.23.0's crypto builtins. The three digests are written in plain
JavaScript over 32-bit words (the gate bans the host's hash globals); `digest(algorithm, bytes)` exports
the raw digest bytes for the HMAC leaf. A non-string operand throws `eval_type_error`:
`crypto.md5: operand 1 must be string but got <type>`; strict mode raises it, non-strict mode leaves the
call undefined.
