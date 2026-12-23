# L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object

`urlquery.encode(s)` is Go's `url.QueryEscape` as OPA v1.23.0 calls it: the string's UTF-8 bytes,
`[A-Za-z0-9-_.~]` kept, a space as `+`, every other byte `%XX` with uppercase hex, so `a=b+1` becomes
`a%3Db%2B1`. `urlquery.decode(s)` is `url.QueryUnescape`: `+` is a space, `%XX` in either hex case is a
byte, and the bytes read back as UTF-8 with U+FFFD for each invalid byte. A bad escape is
`eval_builtin_error` with Go's message, `invalid URL escape "%zz"`, the escape as written and cut at the
string's end (`"%"`, `"%2"`); without `--strict-builtin-errors` the call is undefined.

`urlquery.encode_object(o)` builds Go's `url.Values` and answers `Values.Encode()`: keys sorted, each
key and value QueryEscape'd, pairs joined with `&`. A value may be a string, an array of strings (in
its own order) or a set of strings (in set order); an empty array or set contributes no pair. Any other
value is OPA's operand error, `values must be string, array[string], or set[string]`. A non-string key
is read through `ast.JSON`, as OPA reads the object, and becomes its JSON text.

`urlquery.decode_object(s)` is `url.ParseQuery`: `&`-separated `key=value` parts, a part without `=`
having value `""`, empty parts and empty keys skipped, `+` and `%XX` decoded in key and value, and
repeated keys gathered into an array in the order seen, so `a=1&b&a=2` is `{"a": ["1", "2"], "b": [""]}`
and `""` is `{}`. A part holding `;` fails with `invalid semicolon separator in query` and a bad escape
with Go's message; either makes the whole call that error. A non-string or non-object operand is the
catalogue's type error.

Tests: `test/L071-urlquery.js` (expected outcomes are OPA v1.23.0's).
