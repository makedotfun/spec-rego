# L066-json-marshal-options: json.marshal_with_options

`json.marshal_with_options(x, options)` is `json.marshal(x)`'s JSON text laid out as OPA v1.23.0 lays it out for the
options object. `"pretty"` (a boolean) turns the layout on or off; `"prefix"` and `"indent"` (strings) are what Go's
`json.MarshalIndent` puts before every line and repeats per nesting level, the indent defaulting to a tab. Giving a
prefix or an indent without `"pretty"` turns pretty on, so `{}` and `{"pretty": false}` write the compact text (the
latter ignoring any prefix and indent), while `{"prefix": "JSON => "}` writes each line behind that prefix, members
one tab deeper than their brackets. Empty arrays and objects stay inline (`[]`, `{}`), a scalar is just itself behind
the prefix, and an object's name and value are split by `": "`.

An options object OPA refuses is refused with OPA's own `eval_type_error`, its keys taken in OPA's order: not an
object (`operand 2 must be object but got string`), a non-string key (`operand 2 failed to stringify key 1 at index
0: ...`), an unknown key (`operand 2 object contained unknown key "bogus"`), or a value of the wrong type
(`operand 2 key "pretty" failed cast to bool`, `operand 2 key "prefix" failed cast to string: ...`).

Tests: `test/L066-json-marshal-options.js` (expected outcomes are OPA v1.23.0's).
