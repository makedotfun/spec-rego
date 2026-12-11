# L006-result — the result set

`src/result.js` exports `resultSet(rows)` and `jsonOf(value)`.

A row is `{"bindings": {...}, "expressions": [{"text", "value"}]}` with bindings omitted when none are bound; every object's keys are in code-point order; a set is an array in `compare()` order; an object key that is not a string is keyed by the JSON text of the key. The rows are sorted by their canonical text in code-point order; no rows is `[]`.
