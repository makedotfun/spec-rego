// G03-json-paths, shared by L062-json-filter and L063-json-remove: the one path syntax and the one path tree
// both leaves read (DESIGN.md "Leaves"). A path is a string of segments joined by "/" (leading slashes are
// dropped, an empty string is no path at all, a string of slashes alone is the one empty segment) or an array
// of segment values taken as they are. The paths operand is a set or an array of such paths.
//
// The tree's children are keyed by segment value, so a number segment names a number object key or a number
// set element and never an array index, while the string segment "1" names the string key "1", the set
// element "1" and array index 1 alike. Filtering keeps, at each object, array or set, only the entries the
// tree names, recursing into them; a node where a path ends keeps its whole subtree, and a scalar the tree
// reaches into is kept as it stands. Removing is the same walk inverted: an entry a path ends at is dropped,
// the rest recursed into or kept, and a scalar is unchanged. Neither walk mutates its input: every container
// on a touched path is rebuilt with objectOf/arrayOf/setOf, untouched subtrees are shared.

import { operandError, operandOf } from '../../core/operands.js';
import { arrayOf, isArray, isObject, isSet, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

const REMOVED = Symbol('removed');

function newNode() {
  return { terminal: false, children: new Map() };
}

function stringSegments(path) {
  if (path === '') return [];
  const parts = path.split('/');
  while (parts.length > 1 && parts[0] === '') parts.shift();
  return parts;
}

function insert(root, segments) {
  if (segments.length === 0) return;
  let node = root;
  for (const segment of segments) {
    const key = keyOf(segment);
    if (!node.children.has(key)) node.children.set(key, newNode());
    node = node.children.get(key);
  }
  node.terminal = true;
}

/** The path tree of a paths operand, with OPA's operand errors under the builtin's name. */
export function pathTree(name, paths) {
  operandOf(name, 2, paths, 'set', 'array');
  const root = newNode();
  for (const path of paths) {
    if (typeof path === 'string') {
      insert(root, stringSegments(path));
    } else if (isArray(path)) {
      insert(root, path);
    } else {
      const want = 'must be one of {set, array} containing string paths or array of path segments';
      throw operandError(name, 2, `${want} but got ${typeName(path)}`);
    }
  }
  return root;
}

/** The target operand, which both builtins require to be an object. */
export function targetObject(name, target) {
  return operandOf(name, 1, target, 'object');
}

function childOf(node, segment) {
  return node.children.get(keyOf(segment));
}

function filterValue(value, node) {
  if (node.terminal) return value;
  if (isObject(value)) {
    const kept = [];
    for (const [key, entry] of value.entries()) {
      const child = childOf(node, key);
      if (child !== undefined) kept.push([key, filterValue(entry, child)]);
    }
    return objectOf(kept);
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

function removeValue(value, node) {
  if (node.terminal) return REMOVED;
  if (isObject(value)) {
    const kept = [];
    for (const [key, entry] of value.entries()) {
      const child = childOf(node, key);
      if (child === undefined) {
        kept.push([key, entry]);
      } else {
        const next = removeValue(entry, child);
        if (next !== REMOVED) kept.push([key, next]);
      }
    }
    return objectOf(kept);
  }
  if (isArray(value)) {
    const kept = [];
    value.forEach((entry, index) => {
      const child = childOf(node, String(index));
      if (child === undefined) {
        kept.push(entry);
      } else {
        const next = removeValue(entry, child);
        if (next !== REMOVED) kept.push(next);
      }
    });
    return arrayOf(kept);
  }
  if (isSet(value)) {
    const kept = [];
    for (const entry of value.values()) {
      const child = childOf(node, entry);
      if (child === undefined) {
        kept.push(entry);
      } else {
        const next = removeValue(entry, child);
        if (next !== REMOVED) kept.push(next);
      }
    }
    return setOf(kept);
  }
  return value;
}

/** json.filter's walk: the target object cut down to the paths. */
export function filterPaths(target, root) {
  return filterValue(target, root);
}

/** json.remove's walk: the target object with the paths taken out. */
export function removePaths(target, root) {
  const next = removeValue(target, root);
  return next === REMOVED ? objectOf() : next;
}
