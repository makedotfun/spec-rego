# L065-json-marshal

`json.marshal(value)`: Go's encoding/json over an OPA value — object entries in compare() order, non-string keys as their JSON text, sets as sorted arrays, numbers as their own text, strings HTML-escaped (`<`, `>`, `&`, U+2028/29) with lone surrogates as U+FFFD. Iterative; exports `marshal(value)` for L066.
