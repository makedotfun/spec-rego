# L051-object-remove-filter

`object.remove(obj, keys)` returns `obj` without the entries whose key is listed in `keys`;
`object.filter(obj, keys)` returns only those entries, values whole. Both act on the top level only —
nested paths belong to `json.remove`/`json.filter`, so an array among the keys is a key in its own
right (matched by value, like object and set keys), never a path. `keys` may be a set or array of keys
of any type, or an object, of which only the top-level keys count and the values are ignored
(`object.remove({"a": {"b": 1}, "x": 2}, {"a": {"b": 1}})` is `{"x": 2}`). Listed keys the object does
not hold are ignored, and duplicates in an array of keys collapse. A non-object first operand, or a
second operand that is not an object, set or array, is an `eval_type_error` in OPA's operand wording
(operand 1 checked first); non-strict calls are undefined.
