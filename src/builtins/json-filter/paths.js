// Shared path parsing and path-tree builder for G03-json-paths (L062-json-filter, L063-json-remove).

import { operandError, operandOf, operandTypeError } from '../../core/operands.js';
import { isArray, isSet, isString, keyOf, objectOf, typeName } from '../../core/value.js';

function unescapeSegment(segment) {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~');
}

function parsePath(elem, name) {
  if (isString(elem)) {
    if (elem === '') return [];
    const trimmed = elem.replace(/^\/+/, '');
    return trimmed.split('/').map(unescapeSegment);
  }
  if (isArray(elem)) return [...elem];
  const msg = `must be one of {set, array} containing string paths or array of path segments but got ${typeName(elem)}`;
  throw operandError(name, 2, msg);
}

function insertPath(root, path) {
  if (path.length === 0) return;
  let node = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    const seg = path[i];
    const id = keyOf(seg);
    const existing = node.get(id);
    if (existing === undefined) {
      const next = new Map();
      node.set(id, { key: seg, val: next });
      node = next;
    } else if (existing.val === null) {
      return;
    } else {
      node = existing.val;
    }
  }
  const last = path[path.length - 1];
  const lastId = keyOf(last);
  const prev = node.get(lastId);
  node.set(lastId, { key: prev === undefined ? last : prev.key, val: null });
}

function mapToObject(map) {
  const pairs = [];
  for (const { key, val } of map.values()) {
    pairs.push([key, val === null ? null : mapToObject(val)]);
  }
  return objectOf(pairs);
}

export function parseJsonPaths(name, args) {
  const obj = operandOf(name, 1, args[0], 'object');
  const rawPaths = args[1];
  if (!isArray(rawPaths) && !isSet(rawPaths)) {
    throw operandTypeError(name, 2, rawPaths, 'set', 'array');
  }
  const items = isArray(rawPaths) ? rawPaths : rawPaths.values();
  const root = new Map();
  for (const elem of items) {
    insertPath(root, parsePath(elem, name));
  }
  return { obj, tree: mapToObject(root) };
}
