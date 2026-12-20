# L066-json-marshal-options: json.marshal_with_options

`json.marshal_with_options(x, options)` is `json.marshal(x)` pretty-printed as Go's `json.MarshalIndent` writes it:
`prefix` begins every line, `indent` repeats per depth (a tab unless given), and giving either turns pretty on.
`{"pretty": true}` uses the defaults, `{"pretty": false}` and `{}` are the compact form, empty arrays and objects stay
`[]`/`{}`, and an unknown option key is an `eval_type_error`.

Tests: `test/L066-json-marshal-options.js` (expected outcomes are OPA v1.23.0's).
