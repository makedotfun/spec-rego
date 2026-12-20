# L066-json-marshal-options: json.marshal_with_options

`json.marshal_with_options(x, options)` is `x` as JSON text under `options`, as OPA v1.23.0 gives it. The options
object may name `pretty` (a boolean), `prefix` and `indent` (strings); any other key, a non-string key, or a value
of the wrong type is refused with OPA's operand error. The indent defaults to a tab and the prefix to nothing.
Naming a prefix or an indent asks for pretty printing unless `pretty` itself is given, and an explicit
`"pretty": false` wins over both, giving the compact text `json.marshal` gives. Pretty text is Go's
`MarshalIndent` form — each element on its own line beginning with the prefix and one indent per level, `": "` after
a key, empty arrays and objects unbroken — with the prefix also before the first line. The value itself is encoded
as `json.marshal` encodes it: numbers keep their written text, sets become arrays in set order, object keys become
strings (a non-string key its own JSON text) sorted by code point, and strings take Go's HTML-safe escapes.

Tests: `test/L066-json-marshal-options.js` (expected outcomes are OPA v1.23.0's).
