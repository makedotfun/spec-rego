# L088-jwt-decode

`io.jwt.decode(token)` answers `[header, payload, signature]` with OPA v1.23.0's semantics:
header and payload are the JSON objects the first two base64url sections decode to (numbers
keep their text, a repeated key keeps its last value), and the signature is the lowercase hex
of the bytes the third section decodes to. Nothing is verified; an empty signature is `""`.

- Sections decode padded or unpadded, CR/LF ignored, as Go's base64url decoder (via OPA's
  `base64url.decode`) takes them; a bad section is
  `JWT <header|payload|signature> had invalid encoding: illegal base64 data at input byte N`.
- No period is `encoded JWT had no period separators`; any other section count is
  `encoded JWT must have 3 sections, found N`. All failures are `eval_builtin_error` under
  `io.jwt.decode: `, undefined when not strict; a non-string operand is the operand type error.
- The header is read first: bad JSON or a non-object is `bad JWT header: …`, and a header with
  an `enc` member (any value) is `JWT is a JWE object, which is not supported`, decided before
  the payload section is decoded. Payload JSON failures are unprefixed
  (`invalid JSON: …`, `decoded JSON type was not an Object`) and precede signature decoding.
- A header `cty` of exactly `"JWT"` is a nested token: the payload text, quotes trimmed from
  both ends, is decoded again and the innermost triple answered, the outer signature unread.
  Any other `cty` (including `"jwt"` and non-strings) is not nesting.

Judgement calls / risks: self-contained until L070/L067 land (base64url reader and Go JSON
syntax wording written in the leaf over core's JSON reader, numbers' exponent bound included).
The corrupt-input byte for exotic padding placements, the Go JSON message for exotic syntax
errors, and invalid UTF-8 in a section (read as U+FFFD; signature bytes are hexed exactly)
are reconstructed from Go/OPA behaviour, not verified against OPA directly. OPA type-asserts
`cty` to a string; a non-string `cty` is treated as not nested here rather than reproducing
that panic.
