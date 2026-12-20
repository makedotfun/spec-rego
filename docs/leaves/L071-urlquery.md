# L071-urlquery: `urlquery.encode`, `.decode`, `.encode_object`, `.decode_object`

Implements the four builtins matching OPA v1.23.0 over Go's `net/url`
(`QueryEscape`, `QueryUnescape`, `Values.Encode`, `ParseQuery`).

## Semantics

- **`urlquery.encode(s)`**: operand 1 must be `string`. Letters, digits and
  `-`, `_`, `.`, `~` pass through, a space becomes `+`, and every other byte
  of the string's UTF-8 form is percent-encoded with uppercase hex
  (`"a b+c"` → `"a+b%2Bc"`, `"é"` → `"%C3%A9"`).
- **`urlquery.decode(s)`**: operand 1 must be `string`. `+` becomes a space
  and each `%XX` (either hex case) becomes a byte; the bytes are then read as
  UTF-8 as Go reads a string, so a byte that starts no well-formed sequence
  (stray continuation, overlong form, surrogate, past U+10FFFF, cut short)
  becomes U+FFFD and the scan moves on by that one byte. A malformed escape
  raises `eval_builtin_error: urlquery.decode: invalid URL escape "%zz"`,
  where the quoted part is the `%` and the two bytes after it (fewer at the
  end of the string), quoted as Go's `strconv.Quote` quotes those bytes — so
  `"%😀"` reports `"%` + `\xf0\x9f"`, the first two bytes of the character.
- **`urlquery.encode_object(obj)`**: operand 1 must be `object` whose keys
  are strings and whose values are a string, an array of strings or a set of
  strings. Pairs are `key=value` joined by `&`, keys in string order, an
  array value repeated in array order and a set value in set order, keys and
  values escaped as `encode` escapes. An empty object is `""`; an empty
  array or set value contributes no pair. A value of another type raises
  `eval_type_error: urlquery.encode_object: operand 1 must be one of
  {string, array, set} but got <type>`; a non-string key or element raises
  `... operand 1 must be string but got <type>`.
- **`urlquery.decode_object(s)`**: operand 1 must be `string`. Go's
  `ParseQuery`: `&`-separated segments, empty ones skipped, key and value
  split at the first `=` (no `=` means an empty value, so `"b"` gives
  `{"b": [""]}` and `""` gives `{}`), both sides unescaped as `decode`
  unescapes, and repeated keys gather their values in order into an array.
  A segment containing a literal `;` raises
  `eval_builtin_error: urlquery.decode_object: invalid semicolon separator
  in query` (an escaped `%3B` is fine); a malformed escape raises the
  `invalid URL escape` error above under this builtin's name. When several
  segments are bad, the first malformed escape is reported, unless a `;`
  segment comes after it, whose error replaces it, matching `ParseQuery`'s
  error handling.

Non-strict evaluation leaves a failing call undefined, as with every builtin.
