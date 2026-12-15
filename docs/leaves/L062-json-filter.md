# L062-json-filter: json.filter

`json.filter(object, paths)` as OPA v1.23.0's `v1/topdown/json.go` (`getJSONPaths`, `parsePath`, `pathsToObject`)
over `v1/ast/term.go`'s `filterObject`, in group G03-json-paths with L063-json-remove: the path reading and tree
live in `src/builtins/json-filter.js` and `json.remove` imports `jsonPathTree` and `jsonWalk` from it.

Operand 1 must be an object and operand 2 a set or array of paths, checked in that order; a path is a string or an
array of segments, and any other element of operand 2 is refused with `operand 2 must be one of {set, array}
containing string paths or array of path segments but got <type>`, all `eval_type_error`. A string path drops every
leading `/`, is cut on `/`, and unescapes `~1` to `/` then `~0` to `~` per segment, so `""` is the empty path,
`"/"` is the one segment `""`, and there is no wildcard. An array path's segments are values as they stand, matched
against object keys and set elements by value; only a string segment matches an array index, and only the index's
plain decimal text.

The paths build one tree whose nodes are leaves (a path ends: keep the whole value) or segment maps. A leaf
dominates a subtree under it in either order, duplicates collapse, and the empty path (`""` or `[]`) contributes
nothing — it does not name the root. Filtering keeps what the tree names: object keys, array indices (closing up),
set elements by whole value (filtered, duplicates collapsing); a scalar under a subtree is kept as it is, so
`{"a": 1}` filtered by `{"a/b"}` stays `{"a": 1}`; names the value does not hold are ignored.
