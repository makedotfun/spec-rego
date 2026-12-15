// L063-json-remove: json.remove. Its row is in DESIGN.md "Leaves" (group G03-json-paths: the same path syntax
// and path tree as json.filter, kept self-contained in this file).
//
// Semantics are OPA v1.23.0's (v1/topdown/json.go builtinJSONRemove/jsonRemove over getJSONPaths/parsePath/
// pathsToObject; the algorithm is ported from there: Copyright The OPA Authors, Apache License, Version 2.0, see
// NOTICE.md):
//
// - Operand 1 must be an object, operand 2 a set or array of paths, checked in that order; anything else is an
//   eval_type_error in OPA's words. A path is a string or an array of segments; any other element of operand 2 is
//   refused the same way, in array order, or in the set's sorted order.
// - A string path drops every leading `/`, is cut on `/`, and each segment unescapes `~1` to `/` then `~0` to `~`.
//   So "" is the empty path, "/" and "///" are the one segment "", "a/" is ["a", ""], and "/a/b" is ["a", "b"].
//   There is no wildcard. An array path's segments are values as they stand, matched against object keys and set
//   elements by value; only a string segment ever matches an array index, and only the index's plain decimal
//   text ("0", "1", …).
// - The paths build one tree: a node is either a leaf (the path ends here: drop the whole value) or a map of
//   segment to subtree. A leaf dominates a subtree under it whichever path came first, duplicates collapse, and
//   the empty path ("", or []) contributes nothing at all — it does not name the root, so the result is always
//   an object.
// - Removing walks value and tree together: a leaf drops the value; a name the tree does not hold keeps the value
//   whole; a scalar under a subtree stands ({"a": 1} minus {"a/b"} stays {"a": 1}); an object keeps every key
//   whose value survives, an object emptied this way standing as {}; an array drops the named indices (named
//   against the original array) and closes up, the rest removed under their index's subtree; a set drops the
//   elements the tree names by whole value, the rest removed under theirs, duplicates collapsing. Names the
//   value does not hold are ignored, and the input value is never changed.

import { operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isScalar, isSet, keyOf, objectOf, setOf, typeName } from '../core/value.js';

const NAME = 'json.remove';

// One string path's segments (parsePath): "" is empty; otherwise leading slashes go, then cut on `/` and unescape.
function stringSegments(path) {
  if (path === '') return [];
  return path.replace(/^\/+/, '').split('/').map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
}

// One path's segments: a string's, an array's elements as they stand, anything else refused in OPA's words.
function pathSegments(path) {
  if (typeof path === 'string') return stringSegments(path);
  if (isArray(path)) return path;
  const want = 'must be one of {set, array} containing string paths or array of path segments';
  throw operandError(NAME, 2, `${want} but got ${typeName(path)}`);
}

// Operand 2's paths (getJSONPaths): an array's in order, a set's in sorted order, anything else refused.
function pathsOf(operand) {
  if (isArray(operand)) return operand.map(pathSegments);
  if (isSet(operand)) return operand.values().map(pathSegments);
  throw operandTypeError(NAME, 2, operand, 'set', 'array');
}

// Insert one path into the tree (pathsToObject): a Map of keyOf(segment) to subtree, or to null at a leaf. A path
// that runs through a leaf is done (the leaf already covers it); a leaf written over a subtree replaces it.
function insertPath(root, path) {
  let node = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    const id = keyOf(path[i]);
    const child = node.get(id);
    if (child === null) return;
    if (child === undefined) node.set(id, new Map());
    node = node.get(id);
  }
  if (path.length > 0) node.set(keyOf(path[path.length - 1]), null);
}

// Operand 2's path tree: a Map of keyOf(segment) to a subtree Map, or to null where a path ends.
function pathTree(operand) {
  const root = new Map();
  for (const path of pathsOf(operand)) insertPath(root, path);
  return root;
}

// Value and tree walked together (jsonRemove): `node` null is a leaf, so the value is dropped, answered as
// undefined, which no Rego value is. `node` undefined is a name the tree does not hold, keeping the value whole.
// A scalar under a subtree stands. Composites recurse per key, element or index (an index named by its decimal
// text), keeping the entries whose walk survives, arrays closing up and sets collapsing duplicates.
function removeWalk(value, node) {
  if (node === null) return undefined;
  if (node === undefined || isScalar(value)) return value;
  if (isArray(value)) {
    const kept = [];
    value.forEach((item, i) => {
      const rest = removeWalk(item, node.get(keyOf(String(i))));
      if (rest !== undefined) kept.push(rest);
    });
    return arrayOf(kept);
  }
  const pairs = isSet(value) ? value.values().map((v) => [v, v]) : value.entries();
  const kept = [];
  for (const [key, entry] of pairs) {
    const rest = removeWalk(entry, node.get(keyOf(key)));
    if (rest !== undefined) kept.push([key, rest]);
  }
  return isSet(value) ? setOf(kept.map(([, v]) => v)) : objectOf(kept);
}

function jsonRemove([object, paths]) {
  operandOf(NAME, 1, object, 'object');
  return removeWalk(object, pathTree(paths));
}

defineBuiltin(NAME, { fn: jsonRemove });
