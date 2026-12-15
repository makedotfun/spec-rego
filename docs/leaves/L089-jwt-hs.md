# L089-jwt-hs

`io.jwt.verify_hs256(token, secret)`, `io.jwt.verify_hs384` and `io.jwt.verify_hs512` answer whether the
token's third section is the HMAC — SHA-256, SHA-384 or SHA-512 respectively — of its first two sections
exactly as written, `"header.payload"` in UTF-8 bytes, under the secret's UTF-8 bytes (an empty secret, a
unicode secret, and a secret longer than the hash's block all sign as those bytes). A signature of the wrong
length or simply the wrong bytes is `false`, never an error.

That is all that is checked. The header is never decoded, so its `"alg"` is not compared with the builtin's: a
token signed HS256 whose header claims `"alg": "none"` verifies under `verify_hs256`, and a token whose first
two sections are not JSON at all verifies if the signature matches. Expiry, audience and every other claim are
likewise the caller's business, as in OPA.

Judgement calls, where the examples do not reach:

- A token that is not three dot-separated sections is `eval_builtin_error`: `io.jwt.verify_hs256: encoded JWT
  must have 3 sections, found <n>` — the examples pin the two-section wording; an empty token finds 1, and
  `".."` is three empty sections, answering `false` for its empty signature.
- The signature section is read as Go's `RawURLEncoding`: no `=` padding (a padded signature is refused, not
  accepted), CR and LF ignored, a final quantum of two or three characters standing for one or two bytes, and
  non-zero padding bits in that final quantum accepted. Anything else is `eval_builtin_error`:
  `illegal base64 data at input byte <n>`, counting the section's UTF-8 bytes as written, CR/LF included; a
  lone final character (length 1 mod 4) is illegal at itself.
- A non-string token or secret is the ordinary operand type error, positions 1 and 2.
- The parent leaves L088-jwt-decode and L087-hmac have not landed on the campaign head, so the base64url
  reader is written in this leaf and the plain-JavaScript HMAC-SHA machinery (no `node:crypto`, no table of
  constants — the SHA values are taken exactly from roots of the first primes) lives in
  `src/builtins/jwt-hs/hmac.js`, keeping each file under the gate's line limit.
