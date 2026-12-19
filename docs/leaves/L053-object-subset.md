# L053-object-subset: object.subset

`object.subset(super, sub)` answers whether `sub` is a subset of `super`, as OPA v1.23.0 does. Two objects:
every key of `sub` is in `super` and the comparison recurses into the values, but only into object/object,
set/set and array/array pairs; any other pair of values must simply be equal, so `{"a": [1, 2]}` does not
have `{"a": {1}}` as a subset. Two sets: every element of `sub` is an element of `super`, exactly, so a
nested set is never matched partially. Two arrays: `sub` appears in `super` contiguously and in order, as a
substring does (`[1, 2, 3]` has `[2, 3]` as a subset, not `[1, 3]` or `[3, 2]`); the empty array is a subset
of every array. An array `super` with a set `sub` is OPA v1.23.0's counting check, repeats included: the
elements of `super` that are in `sub`, a repeated element counted each time, must reach `sub`'s size, and an
empty `super` answers false even for the empty set, so `object.subset(["a", "a"], {"a", "b"})` and
`object.subset(["a", "a"], {"a"})` are both true. Every other top-level pairing (a set `super` with an array
`sub`, an object with an array, a scalar on either side) throws `eval_type_error`
(`object.subset: both arguments object.subset must be of the same type or array and set`); strict mode raises
it, non-strict mode leaves the call undefined, never false.

Object/object pairs are walked with an explicit worklist, so values nested thousands of objects deep answer instead of overflowing the call stack.
