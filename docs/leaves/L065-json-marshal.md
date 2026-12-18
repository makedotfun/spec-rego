# L065-json-marshal

`json.marshal(value)` writes `value` as JSON text exactly as OPA v1.23.0 does: the value is
converted with `ast.JSON` (a set becomes an array in sorted order; an object becomes a
string-keyed map whose non-string keys are themselves JSON-encoded, with a later entry winning
when two keys land on the same output key) and then encoded with Go's `json.Marshal` (map keys
sorted, `<`, `>`, `&`, U+2028 and U+2029 escaped, control characters as `\u00xx`, a number's
text kept as written).

Exports `marshal(value)` for the leaves below it (L066-json-marshal-options).
