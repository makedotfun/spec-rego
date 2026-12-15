// L063-json-remove: json.remove (DESIGN.md "Leaves", group G03-json-paths with L062-json-filter: one path syntax,
// one path tree, one walk, all read by jsonPathTree/jsonWalk there).
//
// Semantics are OPA v1.23.0's (v1/topdown/json.go builtinJSONRemove/jsonRemove over the same getJSONPaths/parsePath/
// pathsToObject tree as json.filter; the algorithm is ported from there: Copyright The OPA Authors, Apache License,
// Version 2.0, see NOTICE.md). Operand 1 must be an object and operand 2 a set or array of paths, refused in that
// order with json.filter's error words under this builtin's name (see json-filter.js for the path syntax).
//
// Removing walks value and tree together: a leaf (a path ending here) drops the value; a name the tree does not
// hold keeps the value whole; a scalar under a subtree stands ({"a": 1} minus {"a/b"} stays {"a": 1}); an object
// keeps every key, each value removed under its subtree, a key whose value is dropped going with it — an object
// emptied this way stays, as {}; an array drops the named indices and closes up, the rest removed under their
// index's subtree; a set drops the elements the tree names by whole value, the rest removed under theirs,
// duplicates collapsing. Names the value does not hold are ignored, and the result is always an object: the empty
// path contributes nothing, so no path set removes the root itself.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { jsonPathTree, jsonWalk } from './json-filter.js';

function jsonRemove([object, paths]) {
  operandOf('json.remove', 1, object, 'object');
  return jsonWalk(object, jsonPathTree('json.remove', paths), true);
}

defineBuiltin('json.remove', { fn: jsonRemove });
