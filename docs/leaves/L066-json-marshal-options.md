# L066-json-marshal-options: json.marshal_with_options

`json.marshal_with_options(x, options)` is the JSON text of `x` as OPA v1.23.0 gives it: compact like
`json.marshal`, or indented Go's `MarshalIndent` way when the options ask for it. The options object carries only
`prefix` and `indent` strings and a `pretty` boolean. A `prefix` or an `indent` without `pretty` pretty-prints
(the indent defaulting to a tab, the prefix to nothing); an explicit `pretty` decides by itself, so
`{"pretty": false, "indent": "  "}` stays compact. Pretty output puts each member on its own line behind the prefix
and one indent per nesting level, `: ` after each key, empty containers stay `[]` / `{}`, and the prefix heads the
first line too. Numbers keep the text they were written with, sets become arrays in set order, and objects write
their keys as strings, a non-string key becoming its own JSON text, sorted by code point. Strings escape `<`, `>`,
`&`, U+2028 and U+2029 as `\u003c` etc. (Go's HTML-safe encoder), control characters as `\n \r \t` or `\u00XX`;
other characters, U+007F included, are written as they are. A non-object options operand, an unknown key, a
non-string key, or a `prefix` / `indent` / `pretty` of the wrong type is an `eval_type_error` in OPA's words,
checked key by key in sorted key order.

Tests: `test/L066-json-marshal-options.js` (expected outcomes are OPA v1.23.0's).
