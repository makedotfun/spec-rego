# L054-types: type predicates and type_name

`is_array`, `is_boolean`, `is_null`, `is_number`, `is_object`, `is_set` and `is_string` answer whether a
value is of that one type, false for every other type, and `type_name` answers OPA's name of the value's type
(`null`, `boolean`, `number`, `string`, `array`, `object`, `set`), as OPA v1.23.0's type builtins. No operand
type is refused and none of them throws; a set is not an object, and a number is a number whatever its text.
An undefined operand makes the call undefined before any of them runs.
