// Shared JSON path parsing and path-tree construction for G03-json-paths (L062-json-filter, L063-json-remove).
// Matches OPA v1.23.0 (v1/topdown/json.go: getJSONPaths, parsePath, pathsToObject).

import { operandError, operandTypeError } from '../../core/operands.js';
import { isArray, isObject, isSet, isString, keyOf, objectOf, typeName } from '../../core/value.js';

const PATH_ITEM_ERR = 'must be one of {set, array} containing string paths or array of path segments but got ';

function unescapeSegment(segment) {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~');
}

function parseStringPath(text) {
  if (text === '') return [];
  const trimmed = text.replace(/^\/+/, '');
  return trimmed.split('/').map(unescapeSegment);
}

function parsePath(name, item) {
  if (isString(item)) return parseStringPath(item);
  if (isArray(item)) return [...item];
  throw operandError(name, 2, `${PATH_ITEM_ERR}${typeName(item)}`);
}

/** Parse operand 2 of json.filter / json.remove into an array of segment arrays. */
export function getJSONPaths(name, operand) {
  if (isArray(operand)) return operand.map((item) => parsePath(name, item));
  if (isSet(operand)) return operand.values().map((item) => parsePath(name, item));
  throw operandTypeError(name, 2, operand, 'set', 'array');
}

function insertPath(root, path) {
  if (path.length === 0) return;
  let node = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    const seg = path[i];
    const id = keyOf(seg);
    const existing = node.get(id);
    if (!existing) {
      const child = new Map();
      node.set(id, [seg, child]);
      node = child;
    } else if (existing[1] === null) {
      return;
    } else {
      node = existing[1];
    }
  }
  const last = path[path.length - 1];
  const lastId = keyOf(last);
  const prev = node.get(lastId);
  node.set(lastId, [prev ? prev[0] : last, null]);
}

function mapToRegoObject(map) {
  const pairs = [];
  for (const [k, v] of map.values()) {
    pairs.push([k, v === null ? null : mapToRegoObject(v)]);
  }
  return objectOf(pairs);
}

/** Build a RegoObject tree whose leaves are `null`, matching OPA's pathsToObject. */
export function pathsToObject(paths) {
  const root = new Map();
  for (const path of paths) insertPath(root, path);
  return mapToRegoObject(root);
}

/** Validate operand 1 is a RegoObject, else throw eval_type_error. */
export function requireObjectOperand(name, value) {
  if (!isObject(value)) throw operandTypeError(name, 1, value, 'object');
  return value;
}
