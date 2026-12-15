# L071-urlquery

`urlquery.encode`, `urlquery.decode`, `urlquery.encode_object` and `urlquery.decode_object` with
OPA v1.23.0 / Go `net/url` semantics (`QueryEscape`, `QueryUnescape`, `Values.Encode`,
`ParseQuery`).

- Encode: space is `+`, `[A-Za-z0-9-_.~]` stand, every other UTF-8 byte is `%XX` uppercase.
- Decode: `+` is a space, `%XX` (either hex case) is its byte, the bytes read as UTF-8 with
  U+FFFD for invalid sequences. A bad escape is `eval_builtin_error`:
  `invalid URL escape "%zz"` (the escape text truncated to three characters, as Go's).
- `encode_object`: string keys in byte order; a string, array-of-strings or set-of-strings value
  written once per element in order (sets in sorted order), key and value escaped, `k=v` joined
  by `&`. An empty array/set value writes nothing for that key.
- `decode_object`: `ParseQuery` — parts on `&`, empty parts skipped, a part without `=` is a key
  with `""`, `=v` is the empty key, repeated keys gather in order. A `;` in a part
  (`invalid semicolon separator in query`) or a bad escape is the builtin error; when several
  parts fail, the last failure's message stands, as Go's returned error does.

Risks: the operand-element error wording for a non-string key/value inside `encode_object` is
reconstructed in the house style, not verified against OPA; invalid-UTF-8 decode results are
normalised to U+FFFD in the string itself rather than kept as raw bytes.
