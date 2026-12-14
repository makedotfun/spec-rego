# L052-object-union

Implements `object.union` and `object.union_n` in `src/builtins/object-union.js`:

- `object.union(a, b)` validates both operands as `object` via `operandOf` and returns their right-biased asymmetric recursive merge, preserving the first key spelling via `objectOf`.
- `object.union_n(objects)` validates `objects` as an `array` via `operandOf` and every element as an `object` via `operandElementError`, folding left-to-right from `EMPTY_OBJECT`.
