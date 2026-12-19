// L063-json-remove: json.remove. Its row is in DESIGN.md "Leaves".
// Paths: a set/array of "a/b/c" strings or arrays of string segments (string paths follow OPA's
// parsePath: "" is the root, one leading "/" dropped, "~1"->"/" before "~0"->"~"; segment arrays
// are literal). Removing a path deletes that
// object key / array element (arrays close the gap); missing paths are no-ops; the input is not mutated.
// Error wording follows OPA's json.remove examples. Iterative rebuild for deep nesting.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, isString, objectOf, typeName } from '../core/value.js';

function parsePaths(paths) {
  operandOf('json.remove', 2, paths, 'set', 'array');
  const items = isSet(paths) ? paths.values() : paths;
  const out = [];
  for (const p of items) {
    if (isString(p)) {
      if (p === '') { out.push([]); continue; }
      const parts = p.split('/');
      if (parts[0] === '') parts.shift();
      out.push(parts.map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~')));
      continue;
    }
    if (isArray(p) && p.every(isString)) { out.push([...p]); continue; }
    throw operandError('json.remove', 2,
      `must be one of {set, array} containing string paths or array of path segments but got ${typeName(p)}`);
  }
  return out;
}
// Build a path tree: Map segment -> subtree; null subtree means delete here.
function treeOf(paths) {
  const root = new Map();
  for (const path of paths) {
    let node = root;
    for (let i = 0; i < path.length; i++) {
      if (node === null) break;
      if (i === path.length - 1) node.set(path[i], null);
      else {
        if (!node.has(path[i])) node.set(path[i], new Map());
        node = node.get(path[i]);
      }
    }
    if (path.length === 0) return null;
  }
  return root;
}
function remove([target, paths]) {
  operandOf('json.remove', 1, target, 'object');
  const tree = treeOf(parsePaths(paths));
  if (tree === null) return objectOf();
  // frame: {value, node, entries/items, keys, i, pending}
  const stack = [{ value: target, node: tree, out: [], keys: null, i: 0, pending: null }];
  let result = target;
  while (stack.length) {
    const f = stack[stack.length - 1];
    const obj = isObject(f.value);
    if (f.keys === null) f.keys = obj ? f.value.keys() : f.value.map((_, i) => String(i));
    if (f.pending !== null) { f.out.push([f.pending, result]); f.pending = null; }
    if (f.i >= f.keys.length) {
      result = obj ? objectOf(f.out) : arrayOf(f.out.map((e) => e[1]));
      stack.pop(); continue;
    }
    const k = f.keys[f.i++];
    const child = obj ? f.value.get(k) : f.value[Number(k)];
    if (!f.node.has(k)) { f.out.push([k, child]); continue; }
    const sub = f.node.get(k);
    if (sub === null) continue; // delete
    if (isObject(child) || isArray(child)) {
      f.pending = k;
      stack.push({ value: child, node: sub, out: [], keys: null, i: 0, pending: null });
    } else f.out.push([k, child]); // path continues into a scalar: no-op
  }
  return result;
}
defineBuiltin('json.remove', { fn: remove });
