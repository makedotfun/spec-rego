# L054-types: The type builtins

`is_array`, `is_boolean`, `is_null`, `is_number`, `is_object`, `is_set` and `is_string` answer whether
their one argument is of that type, and `type_name` answers the argument's type as one of `"null"`,
`"boolean"`, `"number"`, `"string"`, `"array"`, `"object"` and `"set"`, as OPA v1.23.0's do. Every
argument type is accepted — the catalogue declares each `(any) => …` — so a value of the wrong type is
simply `false`, never a builtin error, strict or not; an undefined argument leaves the call undefined.
An empty set (`set()`) and an empty object (`{}`) stay apart. Each builtin is core/value.js's predicate
(or its `typeName`) applied to the argument, registered as a plain `{fn}` builtin, so the output-argument
form (`is_number(x, y)`, `type_name(x, y)`) and a captured `false` behave as they do for every builtin.
