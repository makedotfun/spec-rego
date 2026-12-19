# L051-object-remove-filter

`object.remove(obj, keys)` is `obj` without the named top-level keys and `object.filter(obj, keys)` is
`obj` with only the named top-level keys. `keys` is a set, an array, or an object (whose keys are the
keys); keys of any type match by value, a key `obj` does not have is ignored, an empty collection
removes nothing (filter: keeps nothing), and the input is never mutated. A wrong operand type throws
`eval_type_error` in OPA's words (the keys operand must be one of `{object, set, array}`); strict mode
raises it, non-strict mode leaves the call undefined, as OPA v1.23.0's builtins do.
