# L053-object-subset

Implemented `object.subset` in `src/builtins/object-subset.js` following OPA v1.23.0's `topdown/subset.go`:
objects recurse where both values are objects, both sets or both arrays (equal otherwise); sets compare elements
whole; arrays need the sub array as one contiguous run; an array and a set count down the set's size once per array
element found in it, duplicates included, so `[1, 1]` holds `{1, 2}` and `[]` does not hold `set()`. Any other
pairing throws OPA's operand error (`eval_type_error`, "both arguments object.subset must be of the same type or
array and set").
