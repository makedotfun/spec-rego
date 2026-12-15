# L068-walk: Walking a document

`walk(x)` is OPA v1.23.0's relation builtin, declared `(any) => [array[any], any]`. It produces one
`[path, value]` pair for `x` itself — path `[]` — and one for every value nested under it, so
`walk(x, [path, value])`, `[path, value] := walk(x)` and `pair = walk(x)` all bind once a pair. The
output is unified against each pair, so a partly ground pattern selects: `walk(x, [["a", k], v])` binds
only the pairs under `"a"`, a ground pair holds exactly when the walk reaches it, and a wildcard path,
`walk(x, [_, v])`, yields the same values as naming the path, duplicates included — every occurrence
yields, so `walk([1, 1], [_, 1])` holds twice.

Pairs come in pre-order: a node before its children, an array's elements in index order, an object's
values in the order of their keys and a set's elements in element order, both the total order of values
(null, boolean, number, string, array, object, set, then within the type). So `walk({"b": 2, "a": 1})`
yields `[[], {"a": 1, "b": 2}]`, then `[["a"], 1]`, then `[["b"], 2]`, and an array comprehension over
`walk` collects the pairs in that order.

The path is the array of keys from `x` down to the value. An array index is a number; an object key is
itself, whatever its type, with a number key's spelling kept (`{1.50: "x"}` is reached by path `[1.50]`);
a set element is itself, a set's key for an element being the element. Only values are descended into: a
composite object key appears whole in the paths under it but its own insides get no pairs, while a set
element is both key and value, so the walk does descend into it — `walk({{1, 2}})` yields
`[[], {{1, 2}}]`, `[[{1, 2}], {1, 2}]`, `[[{1, 2}, 1], 1]` and `[[{1, 2}, 2], 2]`. Scalars — null, a
boolean, a number, a string (never its characters) — and empty collections yield just their root pair.
Each pair and each path is a fresh array, so paths collected early are never overwritten by later steps.

No operand type is refused and `walk` itself never fails, strict builtin errors or not: an undefined
operand makes the call undefined, as for every builtin. The errors around it are the landed leaves':
`walk()` and `walk(x, y, z)` are the type checker's `rego_type_error` `walk: arity mismatch`, an output
that is no pair, `walk(x, [p])`, is `walk: invalid argument(s)`, replacing `walk` with `with` is refused
because it is a relation, and a template string part calling it is the compile error
`illegal call to relation built-in 'walk' that may cause multiple outputs`.
