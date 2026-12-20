# L066-json-marshal-options

`json.marshal_with_options(x, options)` as OPA v1.23.0 answers it.

- Options: `"pretty"` (boolean), `"prefix"` (string), `"indent"` (string).
  Any other key is an `eval_type_error`:
  `json.marshal_with_options: operand 2 object contained unknown key "<key>"`.
- Pretty printing is on when `"pretty"` is true, and also when `"prefix"` or
  `"indent"` is present without `"pretty"`; `"pretty": false` wins over both
  and the answer is compact with no prefix. Defaults: prefix `""`, indent
  `"\t"`. The prefix begins every line, the first included.
- Layout is Go's `MarshalIndent`: one element per line, `": "` after object
  keys, empty arrays/objects stay `[]`/`{}`.
- Value encoding matches `json.marshal` (L065): numbers keep their written
  text, sets are arrays in set order, object keys become strings (a
  non-string key becomes its own compact JSON text) sorted by code point,
  strings take Go's HTML-safe escaping (`<`, `>`, `&`, U+2028, U+2029).
