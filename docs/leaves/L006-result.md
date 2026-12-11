# L006-result — The result set

`resultSet(rows)` is the canonical JSON text of a result set; `jsonOf(value)` is the canonical JSON text of one
value.

## Canonical JSON

- No spaces; object keys sorted by code point at every level (Go's string order, not UTF-16 code units — see
  `compareCodePoints`, where a lone surrogate counts as its own code unit).
- Strings as `JSON.stringify` writes them; a `RegoNumber` as its exact text.
- A `RegoObject` with non-string keys under the JSON text of the key, the last in compare order winning on
  duplicate keys.
- A `RegoSet` as an array in compare order.
- Plain objects and arrays (a row, an expression, bindings) render the same way, so a row's `bindings` and
  `expressions` are canonical too.

## Rows

A row is `{"bindings": ..., "expressions": [{"text": ..., "value": ...}]}`; `bindings` is omitted when the row
binds nothing. Rows are sorted by their canonical texts in code point order.

## Files

- `src/result.js` — `resultSet(rows)`, `jsonOf(value)`, `compareCodePoints(a, b)`.
- `test/L006-result.js`.
