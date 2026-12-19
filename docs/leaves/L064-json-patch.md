# L064-json-patch

`json.patch(target, patches)`: RFC 6902 ops (add/remove/replace/move/copy/test) applied atomically in order over Rego values, sets included (a set step names the element; set add requires segment == value). Paths are string pointers (`""` root, `/a/b` or slashless `a/b`, `~1`/`~0` unescaped in that order) or arrays of segment values. Array indices are digit tokens without leading zeros or integer segments; `-` appends on add only. Any failure is a builtin error (undefined non-strict); extra patch members ignored; input unmutated; iterative rebuild.

`json.pointer_escape(token)`: `~` -> `~0` then `/` -> `~1`.
