# L054-types

`is_array`, `is_boolean`, `is_null`, `is_number`, `is_object`, `is_set`, `is_string` and
`type_name`, each over `any`: no operand type is refused, and a set is neither an array nor an
object. All eight read the one type name `core/value.js` gives a value (OPA's `ast.ValueName`);
the predicates compare it with their own name and `type_name` returns it.
