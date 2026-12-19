# L054-types: Type builtins

`is_array(x)`, `is_boolean(x)`, `is_null(x)`, `is_number(x)`, `is_object(x)`, `is_set(x)` and `is_string(x)`,
as OPA v1.23.0's: each answers whether `x`'s type is the named type, for every defined value, and never
refuses one — a wrong type is `false`, not an error. `type_name(x)` answers the type's name in OPA's words:
`null`, `boolean`, `number`, `string`, `array`, `object` or `set`. A set is not an array and an object is
not a set. An undefined argument makes the call undefined and never reaches the builtin.
