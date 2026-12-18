# L054-types

`is_array`, `is_boolean`, `is_null`, `is_number`, `is_object`, `is_set`,
`is_string` and `type_name`, in `src/builtins/types.js`.

Every operand is declared `any` in the catalogue, so each builtin answers
for every Rego value and none throws on one. A predicate returns a plain
boolean: `false` is a defined answer, bound by the output-argument form
(`is_number("x", y)` binds `y` to `false`), and a body expression holding
that `false` does not hold. `type_name` returns OPA's name of the value's
type: `null`, `boolean`, `number`, `string`, `array`, `object` or `set`.
A set is neither an object nor an array, and a number's name does not
follow its spelling (`1`, `1.0`, `1e2` and a thirty-digit integer are all
`number`).

The readings themselves are `src/core/value.js`'s `is*` predicates and
`typeName`; this leaf registers them under their catalogue names.
