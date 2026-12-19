// G03-json-paths: the one path syntax and path tree json.filter (L062) and json.remove (L063) share, as OPA
// v1.23.0 reads them (v1/topdown/json.go: getJSONPaths, parsePath, pathsToObject, jsonRemove, and ast's
// Object.Filter). This helper lives in L062's owned directory; L063's main file imports it, as the group lands
// together.
//
// A path is a string or an array of segments. A string path is split on '/': every leading '/' is stripped
// first, then each part has '~1' read as '/' and '~0' as '~' (in that order, so '~01' is the key '~1'). The
// empty string is the empty path, which names nothing and is skipped; '/' alone is one empty segment, the
// empty-string key. An array path's segments stand as they are, of any type: a number segment finds a number
// object key or a set element, never an array index or a string key. There is no wildcard: '*' is a plain key.
//
// The paths fold into one tree: a Map from keyOf(segment) to the subtree below it, or to null where a path
// ends. A path that ends at a node wins over every longer path through it, whichever came first, and a longer
// path inserted first is overwritten by the shorter one ending above it. Duplicate paths fold into one.
//
// Walking a value against the tree, a child is looked up by the value's own shape: an object's key as it is, an
// array's index as its decimal string (so '01', '+1' and the number 1 never index an array, and '1' never
// finds a number key), and a set's element as it is. Filtering keeps only the branches the tree names, dropping
// array elements it does not name so the rest close up; removing drops the branches it names, array elements
// likewise. A path that runs past a scalar leaves the scalar standing in both. Sets are rebuilt through setOf,
// so elements a walk makes equal become one.

import { operandError, operandOf, operandTypeError } from '../../core/operands.js';
import { arrayOf, isArray, isObject, isSet, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

// The mark of a branch json.remove dropped. It is no Rego value, so it can never be one a walk returns.
const DROPPED = Object.freeze({ dropped: true });

// One path operand as its segments, or OPA's operand error for an element that is neither string nor array.
function parsePath(name, path) {
  if (typeof path === 'string') {
    if (path === '') return [];
    return path
      .replace(/^\/+/, '')
      .split('/')
      .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  }
  if (isArray(path)) return [...path];
  const want = 'must be one of {set, array} containing string paths or array of path segments';
  throw operandError(name, 2, `${want} but got ${typeName(path)}`);
}

// Folds one path into the tree. An empty path names nothing and is skipped.
function insertPath(root, segments) {
  if (segments.length === 0) return;
  let node = root;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const id = keyOf(segments[i]);
    const child = node.get(id);
    if (child === null) return;
    if (child === undefined) {
      const next = new Map();
      node.set(id, next);
      node = next;
    } else {
      node = child;
    }
  }
  node.set(keyOf(segments[segments.length - 1]), null);
}

// Operand 2 as a path tree: an array of paths in its order, or a set of them in compare() order, so of several
// bad elements the one OPA meets first is the one the error names.
function pathTree(name, paths) {
  if (!isArray(paths) && !isSet(paths)) throw operandTypeError(name, 2, paths, 'set', 'array');
  const root = new Map();
  const items = isArray(paths) ? paths : paths.values();
  for (const path of items) insertPath(root, parsePath(name, path));
  return root;
}

// The subtree under `key`, null where a path ends there, or undefined where no path goes through it.
const childOf = (node, key) => node.get(keyOf(key));

// The part of `value` the tree keeps. A null node is where a path ends: the whole value stands.
function filterValue(value, node) {
  if (node === null) return value;
  if (isObject(value)) {
    const pairs = [];
    for (const [key, entry] of value.entries()) {
      const child = childOf(node, key);
      if (child !== undefined) pairs.push([key, filterValue(entry, child)]);
    }
    return objectOf(pairs);
  }
  if (isArray(value)) {
    const kept = [];
    value.forEach((entry, index) => {
      const child = childOf(node, String(index));
      if (child !== undefined) kept.push(filterValue(entry, child));
    });
    return arrayOf(kept);
  }
  if (isSet(value)) {
    const kept = [];
    for (const entry of value.values()) {
      const child = childOf(node, entry);
      if (child !== undefined) kept.push(filterValue(entry, child));
    }
    return setOf(kept);
  }
  return value;
}

// `value` with the branches the tree names dropped, or DROPPED where a path ends at it. An undefined node is
// where no path goes: the whole value stands.
function removeValue(value, node) {
  if (node === undefined) return value;
  if (node === null) return DROPPED;
  if (isObject(value)) {
    const pairs = [];
    for (const [key, entry] of value.entries()) {
      const kept = removeValue(entry, childOf(node, key));
      if (kept !== DROPPED) pairs.push([key, kept]);
    }
    return objectOf(pairs);
  }
  if (isArray(value)) {
    const kept = [];
    value.forEach((entry, index) => {
      const rest = removeValue(entry, childOf(node, String(index)));
      if (rest !== DROPPED) kept.push(rest);
    });
    return arrayOf(kept);
  }
  if (isSet(value)) {
    const kept = [];
    for (const entry of value.values()) {
      const rest = removeValue(entry, childOf(node, entry));
      if (rest !== DROPPED) kept.push(rest);
    }
    return setOf(kept);
  }
  return value;
}

/**
 * json.filter (`removing` false) and json.remove (`removing` true) over their two operands: an object, then an
 * array or set of paths. The object is checked first, then the paths, then each path in turn, as OPA checks
 * them. The result is always an object: the root tree is a Map, never a path's end, so removing cannot drop it.
 */
export function applyJsonPaths(name, object, paths, removing) {
  operandOf(name, 1, object, 'object');
  const tree = pathTree(name, paths);
  return removing ? removeValue(object, tree) : filterValue(object, tree);
}
