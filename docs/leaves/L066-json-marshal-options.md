# L066-json-marshal-options

`json.marshal_with_options(value, options)` writes `value` as `json.marshal` writes it — a set as an array of its
elements in compare() order, an object with string keys (a non-string key as its JSON text, two keys landing on
one output key collapsing to the later in compare() order) in key order, a number keeping its own text, strings
escaped as Go's `encoding/json` escapes them with HTML escaping on — and pretty-prints that text as Go's
`MarshalIndent` when the options ask for it: the prefix at the start of every line (the first and the closing one
included), one indent per nesting level, `": "` after a colon, and an empty array or object left inline, so
`json.marshal_with_options([], {"indent": "    ", "prefix": "---"})` is `"---[]"`.

The options object may hold only `"pretty"` (boolean), `"prefix"` (string) and `"indent"` (string). An explicit
`"pretty"` decides whether to pretty-print, so `{"pretty": false, "prefix": "NO!", "indent": "BAD!"}` writes
compact. Without `"pretty"`, the presence of `"prefix"` or `"indent"` turns pretty printing on and an empty
options object writes compact. The indent defaults to a tab and the prefix to nothing: `{"pretty": true}` indents
with tabs, `{"indent": "  "}` indents with two spaces and no prefix, and `{"prefix": "JSON => "}` prefixes every
line and indents with tabs.

Judgement calls, where the examples do not reach:

- Presence, not non-emptiness, turns pretty printing on: `{"indent": ""}` pretty-prints with newlines and no
  indentation (an explicit empty indent is not the default tab), and `{"prefix": ""}` pretty-prints with tabs.
  This reads the options as three optional fields, each present or absent.
- An unknown key is `eval_type_error`: `json.marshal_with_options: operand 2 object contained unknown key
  "<key>"`, the wording the examples pin. Keys are read in compare() order, so the first bad key is the one
  refused; a non-string key (reachable only through a value the type checker cannot see into) is named by its
  JSON text, unquoted for a number, so `{1: true}` is `object contained unknown key 1`.
- A known key of the wrong type is likewise `eval_type_error`, worded `object contained key "pretty" of type
  string, expected boolean` (likewise `"prefix"`/`"indent"` expecting string); a non-object options operand is
  the ordinary operand type error. The examples do not pin these wordings.
- The parent leaf L065-json-marshal has not landed on the campaign head, so the compact writing is reproduced in
  this leaf rather than imported; the two must agree, and a later leaf can fold them together.
