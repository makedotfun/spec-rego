# L050-object-get-keys: object.get, object.keys

`object.get(object, key, default)` looks a non-array key up in the object by value (any value may be a key;
`1`, `1.0` and `1e0` are the one key) and answers the default when it is absent. An array key is a path walked
step by step through objects (by value) and arrays (by an index as `ast.Number.Int` reads one, in range;
`1.0` is one, `1e0`, `1.5`, `-1` and a string step are not); a missing key, a bad index or a non-object, non-array value met on the way answers
the default, never an error, and the empty path answers the object itself. `object.keys(object)` is the set of
the object's keys, of whatever type. A non-object first operand throws `eval_type_error`
(`object.get: operand 1 must be object but got <type>`); strict mode raises it, non-strict mode leaves the
call undefined, as OPA v1.23.0's builtins do.
