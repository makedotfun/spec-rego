# L050-object-get-keys: object.get, object.keys

`object.get(obj, key, default)`: with a non-array key, the value under that key or the
default. With an array key, the key is a path: each step looks into an object by key or
into an array by integer index; a missing key, an out-of-range or non-integer index, or
a step into a non-object/non-array yields the default. An empty path returns the object
itself. `object.keys(obj)` is the set of the object's keys. A non-object first operand
is an eval_type_error naming the operand, as OPA's.
