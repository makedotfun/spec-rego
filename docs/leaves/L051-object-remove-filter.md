# L051-object-remove-filter: object.remove, object.filter

`object.remove(object, keys)` drops the named keys from an object and `object.filter(object, keys)` keeps
only them, as OPA v1.23.0's `builtinObjectRemove` / `builtinObjectFilter`. The keys operand is an array or
a set of keys, or an object whose top-level keys alone are the keys — its values are ignored, however
deeply nested, so `object.remove({"a": {"b": {"c": 2}}, "x": 123}, {"a": {"b": {"foo": "bar"}}})` is
`{"x": 123}` and a kept key's value stands whole. Only the top level is touched; walking nested paths is
`json.remove` / `json.filter`'s work. Keys may be any value and match by value (`1` and `1.0` are one key,
`[[7]]` is a key like any other), a key the object does not hold is simply absent, and duplicates in an
array of keys change nothing. The operand object is never changed: each call builds a new object of the
surviving entries.

A wrong operand throws `eval_type_error` in OPA's words, operand 1 checked before operand 2:
`object.filter: operand 1 must be object but got array`, `object.remove: operand 2 must be one of
{object, set, array} but got string`. Whether the error stops the query or only leaves the call undefined
is the evaluator's business (strict builtin errors).
