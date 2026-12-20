# L066-json-marshal-options

`json.marshal_with_options(x, opts)`: L065's Go JSON encoding of `x`, formatted by `opts`.

- `opts` is an object holding only `pretty` (boolean), `prefix` and `indent` (strings, default `""` and
  `"\t"`); any other key is refused with `object contained unknown key "..."` (`eval_type_error`).
- `pretty` defaults to true when `prefix` or `indent` is declared, false otherwise. A false `pretty`
  ignores both and answers exactly as `json.marshal`.
- Pretty output is Go's `MarshalIndent` with the prefix also before the first line: every element on its
  own line, `"key": value` in objects, empty arrays and objects unbroken (`[]`, `{}`).
- Numbers keep their written text, sets are arrays in set order, object keys become strings sorted by
  code point, and strings escape as Go's HTML-safe encoder does, as in L065.
