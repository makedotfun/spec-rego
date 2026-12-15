# L063-json-remove: json.remove

`json.remove(object, paths)` as OPA v1.23.0's `v1/topdown/json.go` (`builtinJSONRemove`, `jsonRemove`), in group
G03-json-paths with L062-json-filter: it reads the same paths into the same tree and walks it through `jsonPathTree`/`jsonWalk` in
`src/builtins/json-filter.js` (see L062-json-filter.md for the path syntax and the operand errors, which this
builtin raises under its own name, operand 1 checked before operand 2).

Removing walks value and tree together: a leaf (a path ending here) drops the value, a name the tree does not hold
keeps the value whole, and a scalar under a subtree stands, so `{"a": 1}` minus `{"a/b"}` stays `{"a": 1}` while
minus `{"a"}` it is `{}`. An object keeps every key whose value survives, an object emptied this way standing as
`{}`; an array drops the named indices and closes up; a set drops the elements named by whole value, the rest
removed under their subtrees, duplicates collapsing. Names the value does not hold are ignored, and the result is
always an object: the empty path contributes nothing, so no path set removes the root itself.
