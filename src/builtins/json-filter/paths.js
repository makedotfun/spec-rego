// Shared path-trie parser for G03-json-paths (`json.filter` and `json.remove`).

import { operandError, operandOf } from '../../core/operands.js';
import {
  arrayOf, isArray, isObject, isSet, isString, keyOf, objectOf, setOf, typeName,
} from '../../core/value.js';

function unescapeSegment(seg) {
  return seg.replace(/~([01])/g, (_, d) => (d === '1' ? '/' : '~'));
}

function segmentsOf(name, item) {
  if (isString(item)) {
    if (item === '') return [];
    return item.replace(/^\/+/, '').split('/').map(unescapeSegment);
  }
  if (isArray(item)) return item;
  throw operandError(
    name,
    2,
    `must be one of {set, array} containing string paths or array of path segments but got ${typeName(item)}`,
  );
}

function insertSegments(root, segments) {
  if (segments.length === 0) return;
  let cur = root;
  for (const seg of segments) {
    if (cur.leaf) return;
    const id = keyOf(seg);
    let next = cur.children.get(id);
    if (next === undefined) {
      next = { leaf: false, children: new Map() };
      cur.children.set(id, next);
    }
    cur = next;
  }
  cur.leaf = true;
  cur.children.clear();
}

export function buildPathTrie(name, obj, paths) {
  operandOf(name, 1, obj, 'object');
  operandOf(name, 2, paths, 'set', 'array');
  const root = { leaf: false, children: new Map() };
  const items = isSet(paths) ? paths.values() : paths;
  for (const item of items) insertSegments(root, segmentsOf(name, item));
  return root;
}

function stepItem(v, child, keep) {
  if (keep) return child === undefined ? undefined : applyTrie(v, child, true);
  if (child === undefined) return v;
  return child.leaf ? undefined : applyTrie(v, child, false);
}

export function applyTrie(val, node, keep) {
  if (keep && node.leaf) return val;
  if (isObject(val)) {
    const pairs = [];
    for (const [k, v] of val.entries()) {
      const next = stepItem(v, node.children.get(keyOf(k)), keep);
      if (next !== undefined) pairs.push([k, next]);
    }
    return objectOf(pairs);
  }
  if (isArray(val)) {
    const out = [];
    for (let i = 0; i < val.length; i += 1) {
      const next = stepItem(val[i], node.children.get(keyOf(String(i))), keep);
      if (next !== undefined) out.push(next);
    }
    return arrayOf(out);
  }
  if (isSet(val)) {
    const out = [];
    for (const elem of val.values()) {
      const next = stepItem(elem, node.children.get(keyOf(elem)), keep);
      if (next !== undefined) out.push(next);
    }
    return setOf(out);
  }
  return val;
}
