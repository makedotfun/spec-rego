# L053-object-subset

`object.subset(super, sub)` is `true` when `sub` is a subset of `super` and undefined otherwise —
never `false`, so a non-subset is caught with `not object.subset(super, sub)`, not by comparing
against `false`.

- **Objects** recurse: every key of `sub` must be in `super`, and the values under each shared key
  must themselves stand in the subset relation. Keys match by value, composite keys included, and
  scalars compare by exact value (`1`, `1.0` and `1e0` are one number; integers beyond double
  precision stay distinct).
- **Sets** test membership: every element of `sub` must be an element of `super`, with no recursion
  into elements — `{"a", "b"}` is not a subset of `{1, {"a", "b", "c"}}`.
- **Arrays** test contiguity: `sub` must appear contiguously and in order within `super`, elements
  equal, again with no recursion.
- **Array super, set sub** tests membership with no regard to order.

The same relations apply to values nested inside objects. A pairing no relation covers — a scalar
super, or a sub whose type the super cannot contain (`object.subset({1}, [1])`,
`object.subset({}, {1})`, `object.subset([1], {})`) — is an `eval_type_error` in OPA's operand
wording at the top level (undefined when not strict), and simply not a subset when nested inside
an object.
