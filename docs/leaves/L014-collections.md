# L014-collections

Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as a key, their elements evaluated.

## Parsing (`src/lang/collections.js`)

- `[` reads an array term, `{` an object term (a `:` after the first element) or a set term, and `set()` the
  empty set; `{}` is the empty object. A trailing comma is allowed in all three, and ref suffixes after a
  collection (`[1, 2][0]`, `{"a": 1}.a`, `{1, 2}[1]`) are the parser core's.
- The first element of a bracketed term — and an object term's first value — stops before a `|`, which hands
  the term to the `comprehension` syntax entry of L026/L027/L028 with the first element (or `[key, value]`)
  read and the `|` consumed, as the parser core's fallback did. The operators looser than `|` (the relations
  and `in`) still belong to that first element, so `[x == 1 | …]`, `[x in xs | …]` and `{"a": x in xs}` read
  whole; a `|` in any later element is set union (`[1, {2} | {3}]`, L049-sets). Until a comprehension leaf
  lands, its stub's not-implemented error is caught by the parser core's fallback exactly as before this leaf,
  so a comprehension still answers as it did on the seed.
- Term-equal set elements and object keys are collapsed as they are read, as OPA's parser builds them: the
  first element or key stands, an object's last value stands, and a value a duplicate overwrites is in no
  later stage's sight (`{1: x, 1: 2}` is `{1: 2}`, with no unsafe `x`). Set elements and object entries are
  stored in term order.

## Evaluation

- An array's elements run left to right. A set's elements and an object's entries run in term order
  (`src/lang/collections/term-order.js`, OPA's `ast.Compare` over terms): scalars first (null, boolean,
  number, string, by value), then variables by name, refs by head and path, arrays, objects and sets element
  by element, comprehensions, and calls last. An object's key runs before its value.
- So of equal elements the one that sorts first stands (`{input.x, 1}` with `input.x` of `1.0` is `{1}`), and
  an object keeps the first key's spelling with the last value (`{1.0: "a", 1: "b"}` is `{1.0: "b"}`,
  `{input.x: "a", 1: "b"}` is `{1: "a"}`). Composite elements and keys are ordinary values.
- An undefined element, key or value makes the whole term undefined. A ref with an unbound variable
  enumerates, binding it for the elements after it in evaluation order (`[input.a[i], i]` binds `i`;
  `[i, input.a[i]]` is undefined; in a set a ref sorts before an array term, a variable before both).
  Builtin errors propagate from the element that raises them, in that same order.
- The core evaluates collections itself, so the leaf's evaluators are registered as nodes and also stand in
  front of the core's through `intercept` (the core's set term dropped composite elements and ran set and
  object terms in written order).

## Matching

- An object or set term matched against a known value (a pattern of `=` or `:=`) matches entry by entry and
  element by element, backtracking over the value's entries and elements with exact size agreement, so a
  variable in a key or an element binds to what it matches (`{k: v} := {"a": 1}` binds `k` and `v`;
  `{x, 2} = {1, 2}` binds `x` to 1; `{x, y} = {1, 2}` binds them both ways). The core's matcher only evaluated
  an object term's keys and a set term whole, binding neither, so the leaf's matchers stand in front of it
  through `intercept('match', …)` likewise. A variable key of an object pattern under `=` is still refused as
  unsafe by the compile stages before matching, as before this leaf.
