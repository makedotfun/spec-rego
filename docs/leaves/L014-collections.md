# L014-collections

Array, object and set terms: `[…]`, `{k: v}`, `{a, b}` and `set()`, with any value as an object key and every
element evaluated (DESIGN.md "The parser" and "Evaluation").

`src/lang/collections.js` registers the `term` syntax entries for `[`, `{` and `set()` and the node evaluators
for `ArrayTerm`, `ObjectTerm` and `SetTerm`. `{}` is the empty object; a colon after the first element makes a
brace term an object, otherwise it is a set. A trailing comma is allowed in each shape, and so is one leading comma (`[, 1]`, `{, 1}`, `{, "a": 1}`), as OPA has it; `set ()` with a space is not the empty set. A `|` after the first
element is handed to the comprehension table's entry for the shape being read (`array`, `object` or `set`), with
the first element — for an object, the `[key, value]` pair — and the opening token.

Evaluation reads elements left to right (an entry's key before its value), so an element may bind a variable a
later element reads, and a ref element enumerates: `[input.a[i], i]` yields one array per index. An element with
no value yet is put off behind the rest and read again, so the binding element may also come later:
`[i, input.a[i]]` and `{i: input.a[i]}` bind `i` from the ref. An element, key or value that still has no value
leaves the whole term undefined, and so does a builtin error inside an element (`[1/0]`), unless strict builtin
errors are on. Any value may be a set element, a composite included
(`{{1, 2}, {2, 3}}`, `{set()}`), and equal elements are one. Any value may be an object key; of two equal keys
the later value stands, with no conflict, as OPA v1.23.0 has it.

The core evaluates collection terms itself, ahead of the registry's node entries, so the evaluators also stand
in front of the core's through `intercept` (core/eval.js), the way L012-assign stands in front of the core's `:=`.
