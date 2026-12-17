// Path parsing and the path tree of json.filter (DESIGN.md "Leaves"). Ported from OPA v1.23.0 v1/topdown/json.go
// (getJSONPaths, parsePath, pathsToObject) and v1/ast/term.go (filterObject); Open Policy Agent is copyright The OPA
// Authors, Apache License 2.0 (NOTICE.md).
//
// A path is a `/`-separated JSON pointer string (each segment unescaped: `~1` is `/`, `~0` is `~`), or an array of
// segments, any value a segment. The paths become one tree: a nested object whose leaves are null. filter keeps the
// document down to the leaves; a null leaf hides every path under it, and a later shorter path replaces a longer
// path's node with a leaf.

import { operandError, operandTypeError } from '../../core/operands.js';
import { arrayOf, isArray, isBoolean, isNumber, isObject, isSet, isString, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

/** The path of one segment list: a string pointer or an array of segments as given. */
function pathOfTerm(name, term) {
  if (isString(term)) return stringPath(term);
  if (isArray(term)) return term;
  const why = 'must be one of {set, array} containing string paths or array of path segments but got ';
  throw operandError(name, 2, `${why}${typeName(term)}`);
}

/** OPA's parsePath for a string: "" is the empty path; leading slashes are trimmed; segments are unescaped. */
function stringPath(text) {
  if (text === '') return arrayOf([]);
  const body = text.replace(/^\/+/, '');
  return arrayOf(body.split('/').map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~')));
}

/** getJSONPaths: the paths of operand 2 (a set or array), in the order the operand iterates them. */
export function pathsOf(name, operand) {
  if (isArray(operand)) return operand.map((term) => pathOfTerm(name, term));
  if (isSet(operand)) return operand.values().map((term) => pathOfTerm(name, term));
  throw operandTypeError(name, 2, operand, 'set', 'array');
}

/** One node of the path tree: key id -> {key, leaf} or {key, children: Map}. */
function node() {
  return new Map();
}

/** Inserts one path into the tree under `root` (pathsToObject's loop). */
function insertPath(root, path) {
  let at = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    const k = path[i];
    const id = keyOf(k);
    const child = at.get(id);
    if (child === undefined) {
      const next = node();
      at.set(id, { key: k, children: next });
      at = next;
      continue;
    }
    if (child.leaf === true) return;
    at = child.children;
  }
  const last = path[path.length - 1];
  at.set(keyOf(last), { key: last, leaf: true });
}

/** The RegoObject of a tree node: its children, a leaf as null. */
function nodeObject(at) {
  const pairs = [];
  for (const entry of at.values()) pairs.push([entry.key, entry.leaf === true ? null : nodeObject(entry.children)]);
  return objectOf(pairs);
}

/** pathsToObject: the tree of `paths` as nested objects with null leaves. An empty path adds nothing. */
export function pathTree(paths) {
  const root = node();
  for (const path of paths) if (path.length > 0) insertPath(root, path);
  return nodeObject(root);
}

/** filterObject: `o` cut down to the paths of the `filter` tree. A null filter keeps `o` whole. */
export function filterObject(o, filter) {
  if (filter === null) return o;
  if (isString(o) || isNumber(o) || isBoolean(o) || o === null) return o;
  if (isArray(o)) return filterArray(o, filter);
  if (isSet(o)) return filterSet(o, filter);
  if (isObject(o)) return filterMap(o, filter);
  return o;
}

function filterArray(items, filter) {
  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const sub = filter.get(String(i));
    if (sub !== undefined) out.push(filterObject(items[i], sub));
  }
  return arrayOf(out);
}

function filterSet(items, filter) {
  const out = [];
  for (const value of items.values()) {
    const sub = filter.get(value);
    if (sub !== undefined) out.push(filterObject(value, sub));
  }
  return setOf(out);
}

// filterObject's object branch iterates the smaller of the object and the filter, and takes each kept key from
// whichever it iterates (as OPA does), so a key written 1 and a filter key written 1.0 keep the iterated side's text.
function filterMap(obj, filter) {
  const pairs = [];
  if (obj.size < filter.size) {
    for (const [k, sub] of filter.entries()) {
      if (obj.has(k)) pairs.push([k, filterObject(obj.get(k), sub)]);
    }
    return objectOf(pairs);
  }
  for (const [k, v] of obj.entries()) {
    if (filter.has(k)) pairs.push([k, filterObject(v, filter.get(k))]);
  }
  return objectOf(pairs);
}


