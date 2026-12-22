# L071-urlquery: URL query encoding

`urlquery.encode`, `urlquery.decode`, `urlquery.encode_object` and `urlquery.decode_object` as OPA
v1.23.0's builtins (Go's `net/url`: `QueryEscape`, `QueryUnescape`, `Values.Encode`, `ParseQuery`).
Operand 1 of `encode`, `decode` and `decode_object` must be a string, and of `encode_object` an
object; a wrong type is the `eval_type_error` `urlquery.encode: operand 1 must be string but got
number` (and so on). Without strict mode the evaluator leaves a failed call undefined.

Strings are handled as their UTF-8 bytes. `encode` writes Go's query-component escaping: a space is
`+`, the unreserved bytes `[A-Za-z0-9-_.~]` stand, every other byte is `%XX` with uppercase hex.
`decode` reverses it: `+` is a space and `%XX` is its byte; the unescaped bytes are read as Go's
JSON output reads a Go string, valid UTF-8 as its rune and each invalid byte as U+FFFD. A bad escape
is the `eval_builtin_error` `invalid URL escape "<Go-quoted bytes>"` (the bytes from the `%`, at
most three; `strconv.Quote` spells them, `\xNN` lowercase for an invalid byte).

`encode_object` converts the object as OPA's `ast.JSON` does: a key that is not a string becomes
its JSON text (Go `encoding/json`, HTML-safe with lowercase `\uXXXX` escapes; a later key with the
same text wins), and values must be a string, an array of strings or a set of strings, else
`eval_type_error` `urlquery.encode_object: operand 1 values must be string, array[string], or
set[string]`. Keys are sorted in byte order, each array or set value in its iteration order, and
the pairs are joined `k=v&k=v` with key and value escaped.

`decode_object` is Go's `ParseQuery`: the query splits on `&` (empty parts skipped), each part on
its first `=` (no `=` means an empty value), key and value unescape as `decode` does, and repeated
keys gather their values into one array in order. More than 10000 parameters is the error `number of
URL query parameters exceeded limit`. A part containing `;` is `invalid semicolon separator in
query`; escape errors keep the first one seen, but a later semicolon overwrites an earlier error, as
Go's error precedence does.

Files: `src/builtins/urlquery.js` registers the four builtins with `defineBuiltin`.
