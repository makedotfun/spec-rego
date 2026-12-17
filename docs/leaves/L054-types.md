# L054-types: Type predicates and type_name

`is_array`, `is_boolean`, `is_null`, `is_number`, `is_object`, `is_set` and `is_string` each take any
value and answer whether it is of that one type, as OPA v1.23.0's type builtins do: the operand is
declared `any`, so no value is refused and none errors, strict or not — a value of another type simply
answers `false` (which, as a body expression, does not hold, and through the output argument binds
`false`). `type_name` answers OPA's name of the value's type: `"null"`, `"boolean"`, `"number"`,
`"string"`, `"array"`, `"object"` or `"set"`. The seven types are disjoint, so exactly one `is_*`
holds of any value and `type_name` names that same type; a set is `"set"`, never `"object"`, and an
empty array, object or set (`[]`, `{}`, `set()`) is still of its type, as is a composite whatever it
holds. An undefined operand leaves the call undefined, as for every builtin. Each builtin is
`src/core/value.js`'s matching predicate (or `typeName`) applied to its single argument.
