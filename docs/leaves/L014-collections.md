# L014-collections

Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`.

- The parser core hands `[`, `{` and `set()` to this leaf; a `|` after the
  first element or key/value pair is handed to the comprehension leaf that
  owns it. `{}` is the empty object and `set()` the empty set; trailing
  commas are allowed, and mixing object pairs with set elements is a parse
  error.
- An array evaluates its elements in source order. A set's elements and an
  object's entries evaluate in OPA's term order: scalars by value first,
  then variables, then refs (by head, then path), then array, object and
  set terms, then calls. Of two equal set elements the one that sorts
  first stands, so `{data.x, 1.0}` with `data.x` equal to `1` is `{1.0}`,
  while `{data.x, [1.0]}` with `data.x` equal to `[1]` is `{[1]}`, the ref
  sorting before the array term; an object keeps the first key's spelling
  with the last value. A set term holds no two term-equal elements and an
  object term no two term-equal keys: of a repeated key the first key
  stands with the last value, the earlier values never evaluated.
- A set may hold composite elements (`{{1, 2}, [3], {"a": 1}, set()}`), and
  an object may key on any value. An element that is undefined makes the
  whole term undefined; a ref element binds its variables for the elements
  evaluated after it.
