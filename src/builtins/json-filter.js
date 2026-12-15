// L062-json-filter: json.filter (DESIGN.md "Leaves", group G03-json-paths with L063-json-remove: one path syntax,
// one path tree). The path reading, tree and walk below are shared with json.remove, which imports them.
//
// Semantics are OPA v1.23.0's (v1/topdown/json.go getJSONPaths/parsePath/pathsToObject and v1/ast/term.go
// filterObject; the algorithm is ported from there: Copyright The OPA Authors, Apache License, Version 2.0, see
// NOTICE.md):
//
// - Operand 1 must be an object, operand 2 a set or array of paths; anything else is an eval_type_error in OPA's
//   words, checked in that order. A path is a string or an array of segments; any other element of operand 2 is
//   refused the same way, in array order, or in the set's sorted order.
// - A string path is JSON-pointer-like: leading slashes are dropped (all of them), the rest is cut on `/`, and each
//   segment unescapes `~1` to `/` then `~0` to `~`. So "" is the empty path, "/" and "///" are the one segment "",
//   "a/" is ["a", ""], and "/a/b" is ["a", "b"]. There is no wildcard.
// - An array path's segments are values as they stand: any type, matched against object keys and set elements by
//   value. Only a string segment ever matches an array index, and only the index's plain decimal text ("0", "1", …).
// - The paths build one tree: a node is either a leaf (the path ends here: keep/remove the whole value) or a map of
//   segment to subtree. A leaf dominates a subtree under it whichever path came first, duplicates collapse, and the
//   empty path ("", or []) contributes nothing at all — it does not name the root.
// - Filtering walks value and tree together: a leaf keeps the value whole; a scalar under a subtree is kept as it
//   is ({"a": 1} filtered by {"a/b"} stays {"a": 1}); an object keeps the keys the tree names, filtered; an array
//   keeps the named indices, filtered and closed up; a set keeps the elements the tree names (by whole value),
//   filtered, duplicates collapsing. Keys and indices the tree does not name are dropped, and names the value does
//   not hold are ignored.

import { operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isScalar, isSet, keyOf, objectOf, setOf, typeName } from '../core/value.js';

// One string path's segments (parsePath): "" is empty; otherwise leading slashes go, then cut on `/` and unescape.
function stringSegments(path) {
  if (path === '') return [];
  const trimmed = path.replace(/^\/+/, '');
  return trimmed.split('/').map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
}

// One path's segments: a string's, an array's elements as they stand, anything else refused in OPA's words.
function pathSegments(name, path) {
  if (typeof path === 'string') return stringSegments(path);
  if (isArray(path)) return path;
  const want = 'must be one of {set, array} containing string paths or array of path segments';
  throw operandError(name, 2, `${want} but got ${typeName(path)}`);
}

// Operand 2's paths (getJSONPaths): an array's in order, a set's in sorted order, anything else refused.
function pathsOf(name, operand) {
  if (isArray(operand)) return operand.map((path) => pathSegments(name, path));
  if (isSet(operand)) return operand.values().map((path) => pathSegments(name, path));
  throw operandTypeError(name, 2, operand, 'set', 'array');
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

/**
 * The path tree of a json.filter/json.remove operand 2 (shared with L063): a Map of keyOf(segment) to a subtree
 * Map, or to null where a path ends. Throws the builtin's operand errors under `name`.
 */
export function jsonPathTree(name, operand) {
  const root = new Map();
  for (const path of pathsOf(name, operand)) insertPath(root, path);
  return root;
}

/**
 * Value and tree walked together, for both builtins (OPA's filterObject and jsonRemove are this one walk):
 * `node` null is a leaf — filtering keeps the value whole, removing drops it, answered as undefined, which no
 * Rego value is. `node` undefined is a name the tree does not hold, which only removing recurses into, keeping
 * the value whole; filtering drops unnamed entries instead of recursing. A scalar under a subtree stands either
 * way. Composites recurse per key, element or index (an index named by its decimal text), keeping the entries
 * whose walk survives, arrays closing up and sets collapsing duplicates.
 */
export function jsonWalk(value, node, removing) {
  if (node === null) return removing ? undefined : value;
  if (node === undefined || isScalar(value)) return value;
  if (isArray(value)) {
    const kept = [];
    value.forEach((item, i) => {
      const child = node.get(keyOf(String(i)));
      if (removing || child !== undefined) {
        const rest = jsonWalk(item, child, removing);
        if (rest !== undefined) kept.push(rest);
      }
    });
    return arrayOf(kept);
  }
  const pairs = isSet(value) ? value.values().map((v) => [v, v]) : value.entries();
  const kept = [];
  for (const [key, entry] of pairs) {
    const child = node.get(keyOf(key));
    if (!removing && child === undefined) continue;
    const rest = jsonWalk(entry, child, removing);
    if (rest !== undefined) kept.push([key, rest]);
  }
  return isSet(value) ? setOf(kept.map(([, v]) => v)) : objectOf(kept);
}

function jsonFilter([object, paths]) {
  operandOf('json.filter', 1, object, 'object');
  return jsonWalk(object, jsonPathTree('json.filter', paths), false);
}

defineBuiltin('json.filter', { fn: jsonFilter });
