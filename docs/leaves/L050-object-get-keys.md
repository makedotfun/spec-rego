# L050-object-get-keys: object.get and object.keys

`object.get(object, key, default)` reads a key, or a path of keys given as an array, answering the default
where the key or any step of the path is missing. A step into an object is by key, into an array by an
integer index, into a set by membership, and into anything else ends at the default; an empty path is the
object itself. `object.keys` is the set of an object's keys. A non-object first operand is
`eval_type_error`: `<name>: operand 1 must be object but got <type>`.
