// L062-json-filter: json.filter.
// OPA's json.filter (topdown/json.go): retains only the selected paths (slash-separated strings
// or segment arrays) from a Rego object using a prefix-pruned path tree.

import { num } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, isString, keyOf, objectOf, typeName } from '../core/value.js';

const NAME = 'json.filter';
const PATH_ERR = 'must be one of {set, array} containing string paths or array of path segments';

function parsePath(raw) {
  if (isString(raw)) {
    const trimmed = raw.replace(/^\/+|\/+$/g, '');
    return trimmed === '' ? [] : trimmed.split('/');
  }
  if (isArray(raw)) return raw;
  throw operandError(NAME, 2, `${PATH_ERR} but got ${typeName(raw)}`);
}

function buildTree(paths) {
  const root = new Map();
  let keepAll = false;
  for (const raw of paths) {
    const segs = parsePath(raw);
    if (segs.length === 0) { keepAll = true; continue; }
    let cur = root;
    for (let i = 0; i < segs.length; i++) {
      const k = keyOf(segs[i]);
      const isLast = i === segs.length - 1;
      if (cur.has(k) && cur.get(k) === null) break;
      if (isLast) {
        cur.set(k, null);
      } else {
        if (!cur.has(k)) cur.set(k, new Map());
        cur = cur.get(k);
      }
    }
  }
  return keepAll ? null : root;
}

function arrayNode(tree, i) {
  const sKey = keyOf(String(i));
  if (tree.has(sKey)) return { hit: true, child: tree.get(sKey) };
  const nKey = keyOf(num(i));
  if (tree.has(nKey)) return { hit: true, child: tree.get(nKey) };
  return { hit: false, child: null };
}

function filterValue(val, tree) {
  if (isObject(val)) {
    const pairs = [];
    for (const [k, v] of val.entries()) {
      const key = keyOf(k);
      if (!tree.has(key)) continue;
      const child = tree.get(key);
      if (child === null) {
        pairs.push([k, v]);
      } else {
        const sub = filterValue(v, child);
        if (sub !== undefined) pairs.push([k, sub]);
      }
    }
    return pairs.length > 0 ? objectOf(pairs) : undefined;
  }
  if (isArray(val)) {
    const out = [];
    for (let i = 0; i < val.length; i++) {
      const { hit, child } = arrayNode(tree, i);
      if (!hit) continue;
      if (child === null) {
        out.push(val[i]);
      } else {
        const sub = filterValue(val[i], child);
        if (sub !== undefined) out.push(sub);
      }
    }
    return out.length > 0 ? arrayOf(out) : undefined;
  }
  return undefined;
}

function builtinJsonFilter([rawObj, rawPaths]) {
  const obj = operandOf(NAME, 1, rawObj, 'object');
  const col = operandOf(NAME, 2, rawPaths, 'set', 'array');
  const paths = isSet(col) ? col.values() : col;
  const tree = buildTree(paths);
  if (tree === null) return obj;
  if (tree.size === 0) return objectOf([]);
  return filterValue(obj, tree) ?? objectOf([]);
}

defineBuiltin('json.filter', { fn: builtinJsonFilter });
