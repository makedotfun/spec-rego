# L054-types: type builtins

`is_array`, `is_boolean`, `is_null`, `is_number`, `is_object`, `is_set`, `is_string` and `type_name`, as
OPA v1.23.0's type builtins. Every operand is `any`: each `is_*` answers whether the value is of that
type, and `type_name` answers `null`, `boolean`, `number`, `string`, `array`, `object` or `set`. None of
them throws.
