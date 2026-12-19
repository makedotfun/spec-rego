# L062-json-filter: json.filter

`json.filter(target, paths)` as OPA v1.23.0's, built with L063 as the group G03-json-paths: one path syntax
and one path tree in `src/builtins/json-filter/paths.js`. A path is a string of segments joined by `/`
(leading slashes dropped, `""` no path at all, slashes alone the one empty segment) or an array of segment
values; the paths operand is a set or array of paths. The tree is keyed by segment value, so a number
segment names a number key or set element and never an array index, while `"1"` names the string key, the
string element and array index 1 alike. Filtering keeps only the entries the tree names at each object,
array (compacted) or set, a path's end keeps its whole subtree, and a scalar reached into stands. Operand
errors are OPA's `eval_type_error` words, target checked before paths. Checked against the public examples
(12/12 for this leaf) and differentially against the OPA v1.23.0 binary.
