# L086-hashes: crypto.md5, crypto.sha1, crypto.sha256

`crypto.md5`, `crypto.sha1` and `crypto.sha256`, each `(string) => string`: the input string encoded as UTF-8,
digested, and returned as lowercase hex. All three digests are plain JavaScript in `src/builtins/hashes/` — no
Node `crypto`, no `Buffer`, no `TextEncoder` — so the leaf passes the gate's global ban list.

## Files

- `src/builtins/hashes.js` — the registrations and the shared export `digest(algorithm, bytes)`, which returns the
  raw digest bytes for `md5`, `sha1` or `sha256` (any other algorithm is an `InternalError`; L087-hmac builds on it).
- `src/builtins/hashes/utf8.js` — `utf8Bytes(text)` (walks code points with `codePointAt`, so a surrogate pair is one
  code point; a lone surrogate reads as U+FFFD, as Go does) and `hexOf(bytes)`.
- `src/builtins/hashes/common.js` — the shared driver: `padded` (0x80, zeros, 64-bit bit length), `loadWords`,
  `wordsOut`, `rotl`/`rotr`, `runDigest`, which pads, runs a compression function over each 64-byte block from
  an initial state, and emits the state as bytes, and `addState`, which folds a round's working variables back
  into the state.
- `src/builtins/hashes/md5.js` — MD5 (RFC 1321). The K table is computed at load: `K[i] = floor(abs(sin(i + 1)) * 2^32)`.
- `src/builtins/hashes/sha1.js` — SHA-1 (FIPS 180-1). No table is needed: the four round constants are single words
  and the schedule is extended from the block.
- `src/builtins/hashes/sha256.js` — SHA-256 (FIPS 180-4). Both tables are computed at load from the first 64 primes:
  K from cube roots, the initial state from square roots, each as `floor(frac(root) * 2^32)`.

## Errors

A non-string operand throws OPA's `eval_type_error` via `core/operands.js` (`crypto.md5: operand 1 must be string
but got number`); the evaluator leaves the call undefined unless strict, exactly as OPA does. Wrong arity and a
ground literal of the wrong type are compile errors from the L004 calls stage (`rego_type_error: crypto.md5: arity
mismatch`, `rego_type_error: crypto.md5: invalid argument(s)`).

## Verification

`test/L086-hashes.js` (7 tests): known vectors, unicode strings, padding boundaries (55/56/63/64/65/119/120/127/128
and 1000 a's), a million a's, strict/non-strict operand errors, arity/compile errors, and `digest` directly.
Every expected value was checked against OPA v1.23.0 (`opa eval`, 75 cases value-for-value including all error
cases); the million-'a' vectors were checked against hashlib, since the OPA CLI itself is killed by a query that
long in this environment.
