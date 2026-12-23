# L071-urlquery

`urlquery.encode`, `urlquery.decode`, `urlquery.encode_object`, `urlquery.decode_object`
match OPA v1.23.0's `v1/topdown/encoding.go` and Go `net/url`.

`encode` applies `QueryEscape` to UTF-8 bytes: ASCII letters, digits and `-_.~` stay,
space becomes `+`, and everything else becomes uppercase `%XX`. `decode` applies
`QueryUnescape`: `+` means space, either hex case is accepted, and escaping is undone
once. An invalid escape raises `eval_builtin_error`, for example
`urlquery.decode: invalid URL escape "%zz"`. Go quotes at most three original bytes,
even when that cuts a Unicode character short. Invalid decoded UTF-8 becomes one
U+FFFD per invalid byte, matching OPA's JSON output and this project's well-formed
string model. OPA internally retains arbitrary bytes; subsequent operations on those
bytes cannot in general be represented by this string model.

`encode_object` first uses OPA's JSON view of its object. Non-string keys become
compact JSON text, with Go's HTML escaping; sets become sorted arrays. Converted key
collisions keep the later original key in Rego order, before values are checked.
Keys sort by their UTF-8 bytes before escaping. String values emit one `key=value`
pair; arrays retain order and duplicates, sets use Rego order, and empty collections
emit no pair. Empty keys and values are allowed. Any other value, or a non-string
array/set element, raises `eval_type_error` with the exact message
`urlquery.encode_object: operand 1 values must be string, array[string], or set[string]`.

`decode_object` returns an object of arrays, keeping each key's values in input
order. It splits on `&` and the first `=`, treats a missing `=` as an empty value,
and ignores empty segments. An empty query yields `{}`. Escaped semicolons are valid;
a literal semicolon raises `eval_builtin_error` with
`urlquery.decode_object: invalid semicolon separator in query`. Any such segment
overrides earlier malformed escapes; otherwise the first bad escape wins, with the
key checked before the value. OPA discards Go's partial result on every error.
Decoded keys are grouped and sorted as raw bytes before conversion to well-formed
strings; if distinct raw keys project to one JSON key, the last one's array stands.
The reference executable (OPA v1.23.0, Go 1.27.4) rejects more than 10,000 segments,
including empty ones, before parsing, with
`urlquery.decode_object: number of URL query parameters exceeded limit`.

Wrong operand types produce `eval_type_error`:
`<name>: operand 1 must be string but got <type>` (or `object` for `encode_object`).
The existing compiler rejects statically known invalid argument types with
`rego_type_error`. Evaluation errors leave a call undefined in loose mode and
propagate in strict mode.

An existing compiler limitation remains outside this leaf: `{[input]: "good"}` is
rejected as an `encode_object` argument even though OPA accepts it. Supplying the
array key as `input` directly (`{input: "good"}`) reaches this implementation and
uses the correct JSON key conversion.

Evidence: the pinned OPA source, Go's `net/url` source, all 11 supplied examples,
and the leaf tests run against both this implementation and the OPA v1.23.0 binary.
The tests cover every ASCII encoding class, all 256 escaped bytes, Unicode and
invalid UTF-8 boundaries, exact error messages, object conversions, query parsing
and the parameter limit.
