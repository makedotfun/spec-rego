# L066-json-marshal-options: json.marshal_with_options

`json.marshal_with_options(x, opts)` is `json.marshal(x)` with OPA v1.23.0's formatting options. `opts` takes
`pretty` (boolean), `prefix` (string, default `""`) and `indent` (string, default a tab); giving `prefix` or
`indent` turns pretty-printing on unless `pretty` is given explicitly, and `pretty: false` wins over both. Pretty
output follows Go's `json.MarshalIndent`: the prefix before the first line and at the start of every line, one
indent per nesting level, `": "` after a colon, and empty arrays and objects left whole (`---[]` for a `---`
prefix). An unknown option key is an operand error, `object contained unknown key "…"`, as are a non-string
`prefix`/`indent`, a non-boolean `pretty` and a non-string key, each in OPA's words.

Tests: `test/L066-json-marshal-options.js` (expected outcomes are OPA v1.23.0's).
