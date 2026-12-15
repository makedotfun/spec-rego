# L063-json-remove: json.remove

`json.remove(object, paths)` as OPA v1.23.0's `v1/topdown/json.go` (`builtinJSONRemove`, `jsonRemove` over
`getJSONPaths`/`parsePath`/`pathsToObject`), in group G03-json-paths with L062-json-filter: the same path syntax
and path tree, kept self-contained in `src/builtins/json-remove.js`.

Operand 1 must be an object and operand 2 a set or array of paths, checked in that order; a path is a string or
an array of segments, and any other element of operand 2 is refused with `operand 2 must be one of {set, array}
containing string paths or array of path segments but got <type>`, all `eval_type_error` (non-strict calls are
undefined). A string path drops every leading `/`, is cut on `/`, and unescapes `~1` to `/` then `~0` to `~` per
segment, so `""` is the empty path, `"/"` is the one segment `""`, and there is no wildcard. An array path's
segments are values as they stand, matched against object keys and set elements by value; only a string segment
matches an array index, and only the index's plain decimal text.

The paths build one tree whose nodes are leaves (a path ends: drop the whole value) or segment maps. A leaf
dominates a subtree under it in either order, duplicates collapse, and the empty path (`""` or `[]`) contributes
nothing — it does not name the root, so the result is always an object. Removing keeps everything the tree does
not name, whole: object keys, array elements (indices named against the original array, dropped ones closing
up), set elements by whole value (removed under their subtrees, duplicates collapsing). A scalar under a subtree
stands, so `{"a": 1}` minus `{"a/b"}` stays `{"a": 1}` while minus `{"a"}` it is `{}`; emptied objects, arrays
and sets stand as `{}`, `[]` and `set()`; names the value does not hold are ignored, and the input is unchanged.
