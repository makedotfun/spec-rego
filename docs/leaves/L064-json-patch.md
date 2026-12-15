# L064-json-patch: json.patch, json.pointer_escape

`json.patch(doc, patch)` as OPA v1.23.0's `v1/topdown/json.go` over its internal jsonpatch: RFC 6902
operations adapted to Rego values, sets included. `json.pointer_escape(segment)` escapes one segment for a
string path (`~` to `~0`, then `/` to `~1`).

Operand 2 must be an array of operation objects (`eval_type_error` otherwise), applied in order; the first
operation that does not apply fails the whole call with `eval_builtin_error`. An operation names `op` (`add`,
`remove`, `replace`, `move`, `copy`, `test`) and `path`; `add`/`replace`/`test` also carry `value`,
`move`/`copy` also carry `from`; unrecognized members are ignored, and a missing member or unknown `op`
fails.

A path is a string or an array of segments. A string is a JSON Pointer: `""` names the whole document,
otherwise one leading `/` is dropped if present (OPA's set examples write `foo/b`), the rest is cut on `/`,
and each segment unescapes `~1` to `/` then `~0` to `~`. An array path's segments are values as they stand,
matched against object keys and set elements by value; a number segment indexes an array, as does a plain
decimal string segment.

`add` inserts into an array (index `0..len`, or `-` to append), sets an object member whether or not it was
there, and adds a set element, whose final path segment must be the value itself. `remove` and `replace`
need their target to exist; replacing a set element swaps it for the value. `test` needs the target to exist
and equal `value`. `move` is remove at `from` then add at `path`, never into its own child; `copy` adds the
value at `from`. Every intermediate segment must exist — missing objects are not created recursively, and a
scalar has no children. The root may be added to, replaced, tested and copied from, but not removed or
moved.
