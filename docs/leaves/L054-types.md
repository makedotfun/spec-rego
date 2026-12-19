# L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name

Each `is_*` builtin answers whether its operand is of the named type, `true` or `false` for every value: a value
of another type gives `false`, never undefined and never an error, so `is_array(input.x) and count(input.x) > 0`
guards the access behind it. `type_name` answers the operand's type name: `null`, `boolean`, `number`, `string`,
`array`, `object` or `set` (an empty `{}` is an object, `set()` a set).
