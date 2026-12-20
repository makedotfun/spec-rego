# L066-json-marshal-options: json.marshal_with_options

`json.marshal_with_options(x, options)` is the JSON text of `x` as OPA v1.23.0 writes it. The options object may hold
`"pretty"` (boolean), `"prefix"` and `"indent"` (strings) and nothing else: an unknown key, or a value of the wrong
type, is an `eval_type_error` in OPA's words (`object contained unknown key "..."`, `key "indent" failed cast to
string: ...`, `key "pretty" failed cast to bool`), checked in indent, prefix, pretty, unknown-key order. With no
option at all, or `"pretty": false`, the text is compact and prefix/indent are ignored. Otherwise it is laid out the
way Go's `MarshalIndent` lays it out: prefix begins every line, indent repeats once per nesting level (a tab when
`"indent"` is absent), an empty array or object stays `[]`/`{}`, and object entries read `"key": value`. Giving
`"prefix"` or `"indent"` without `"pretty"` turns the layout on. Values encode as `json.marshal` encodes them:
numbers keep their written text, sets become arrays in set order, object keys become strings (a non-string key its
own JSON text, a later key in compare order winning a collision) sorted by code point, and strings take Go's
HTML-safe escapes for `<`, `>`, `&`, U+2028 and U+2029.

Tests: `test/L066-json-marshal-options.js` (expected outcomes are OPA v1.23.0's).
