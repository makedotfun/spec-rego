# L053-object-subset: object.subset

OPA v1.23.0's `builtinObjectSubset` (`v1/topdown/subset.go`), in `src/builtins/object-subset.js`:

- Two objects: every key of `sub` is in `super`, and the values under a shared key are equal or themselves in the
  subset relation — recursively for two objects, by membership for two sets, by contiguous appearance for two
  arrays. A nested array against a nested set (or any other unlike pair) does not recurse; it is unequal, so not a
  subset. The object walk uses an explicit stack, not recursion.
- Two sets: every element of `sub` is in `super`, with no recursion into elements (a nested set must match whole).
- Two arrays: `sub` appears in `super` contiguously and in order, elements compared by equality only.
- An array `super` against a set `sub`: OPA counts the elements of `super` that are in `sub`, repeats included,
  answering true once the count reaches `sub`'s size. So a repeated element can stand in for a missing one
  (`object.subset([1, 1], {1, 2})` is true), an empty `sub` is a subset of any non-empty array, and
  `object.subset([], set())` is false. This is v1.23.0's behaviour, kept as it stands.
- Any other pairing of operand types throws `eval_type_error`
  `object.subset: both arguments object.subset must be of the same type or array and set`.

Tests: `node --test test/L053-object-subset.js`. The public examples in `examples/L053-object-subset.json` all pass.
