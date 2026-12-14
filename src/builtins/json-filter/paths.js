// Shared JSON path parsing, operand validation, and path-tree traversal for G03-json-paths.

import { operandError, operandOf, operandTypeError } from '../../core/operands.js';
import { arrayOf, isArray, isObject, isSet, isString, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

function unescapeSegment(seg) {
  return seg.replace(/~([01])/g, (_, d) => (d === '1' ? '/' : '~'));
}

function parsePathItem(name, item) {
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

/** Validates operands and builds the path trie for json.filter / json.remove. */
export function buildPathTree(name, obj, rawPaths) {
  operandOf(name, 1, obj, 'object');
  if (!isArray(rawPaths) && !isSet(rawPaths)) {
    throw operandTypeError(name, 2, rawPaths, 'set', 'array');
  }
  const root = { isLeaf: false, children: new Map() };
  const items = isSet(rawPaths) ? rawPaths.values() : rawPaths;
  for (const item of items) {
    const segs = parsePathItem(name, item);
    if (segs.length === 0) continue;
    let cur = root;
    for (const seg of segs) {
      if (cur.isLeaf) break;
      const id = keyOf(seg);
      let entry = cur.children.get(id);
      if (entry === undefined) {
        entry = { key: seg, node: { isLeaf: false, children: new Map() } };
        cur.children.set(id, entry);
      }
      cur = entry.node;
    }
    cur.isLeaf = true;
    cur.children.clear();
  }
  return root;
}

function stepChild(child, val, keepMissing) {
  if (child === undefined) return { include: keepMissing, value: val };
  if (child.isLeaf) return { include: !keepMissing, value: val };
  return { include: true, value: transformByTree(val, child, keepMissing) };
}

/**
 * Applies `node` recursively to `val`: when `keepMissing` is false (filter), only matched paths survive;
 * when `keepMissing` is true (remove), matched leaf paths are dropped and unmatched paths survive.
 */
export function transformByTree(val, node, keepMissing) {
  if (node.children.size === 0) return keepMissing || node.isLeaf ? val : objectOf([]);
  if (isObject(val)) {
    const pairs = [];
    for (const [k, v] of val.entries()) {
      const res = stepChild(node.children.get(keyOf(k))?.node, v, keepMissing);
      if (res.include) pairs.push([k, res.value]);
    }
    return objectOf(pairs);
  }
  if (isArray(val)) {
    const items = [];
    for (let i = 0; i < val.length; i += 1) {
      const res = stepChild(node.children.get(keyOf(String(i)))?.node, val[i], keepMissing);
      if (res.include) items.push(res.value);
    }
    return arrayOf(items);
  }
  if (isSet(val)) {
    const items = [];
    for (const elem of val.values()) {
      const res = stepChild(node.children.get(keyOf(elem))?.node, elem, keepMissing);
      if (res.include) items.push(res.value);
    }
    return setOf(items);
  }
  return val;
}
