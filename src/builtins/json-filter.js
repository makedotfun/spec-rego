// L062-json-filter: json.filter. Its row is in DESIGN.md "Leaves".
// Paths: a set/array of "a/b/c" strings or arrays of string segments, read into the same path
// tree as json.remove (G03). String paths follow OPA's parsePath: "" is the root, one leading
// "/" is dropped, "~1"->"/" before "~0"->"~"; segment arrays are literal. Keeping a path keeps
// its whole subtree (a terminal path wins over longer ones, either order); arrays keep only the
// named indices, compacted in order; a path descending past a scalar or a set keeps that value;
// missing branches are omitted, present-but-empty branches stay empty containers. The input is
// not mutated. Iterative rebuild for deep nesting.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, isString, objectOf, typeName } from '../core/value.js';

function parsePaths(paths) {
  operandOf('json.filter', 2, paths, 'set', 'array');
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
    throw operandError('json.filter', 2,
      `must be one of {set, array} containing string paths or array of path segments but got ${typeName(p)}`);
  }
  return out;
}
// Build a path tree: Map segment -> subtree; null subtree means keep the whole subtree here.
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
function filter([target, paths]) {
  operandOf('json.filter', 1, target, 'object');
  const tree = treeOf(parsePaths(paths));
  if (tree === null) return target;
  // frame: {value, node, out, keys, i, pending}; pending is the object key awaiting `result`,
  // or '' for an array element (arrays compact, so no key is kept).
  const stack = [{ value: target, node: tree, out: [], keys: null, i: 0, pending: null }];
  let result = target;
  while (stack.length) {
    const f = stack[stack.length - 1];
    const obj = isObject(f.value);
    if (f.keys === null) f.keys = obj ? f.value.keys() : f.value.map((_, i) => String(i));
    if (f.pending !== null) {
      f.out.push(obj ? [f.pending, result] : result);
      f.pending = null;
    }
    if (f.i >= f.keys.length) {
      result = obj ? objectOf(f.out) : arrayOf(f.out);
      stack.pop(); continue;
    }
    const k = f.keys[f.i++];
    if (!isString(k) || !f.node.has(k)) continue;
    const child = obj ? f.value.get(k) : f.value[Number(k)];
    const sub = f.node.get(k);
    if (sub === null || !(isObject(child) || isArray(child))) {
      f.out.push(obj ? [k, child] : child);
      continue;
    }
    f.pending = obj ? k : '';
    stack.push({ value: child, node: sub, out: [], keys: null, i: 0, pending: null });
  }
  return result;
}
defineBuiltin('json.filter', { fn: filter });
