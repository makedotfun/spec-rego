// L062-json-filter: json.filter. The paths (a set or array of "a/b/c" strings and arrays of segments) form a
// tree; the object is walked against it, keeping a value whole where a path ends and rebuilding arrays from the
// indices a path names (a string segment "0" and a number segment 0 both name an array index).

import { num } from '../core/number.js';
import { operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoObject, arrayOf, keyOf, objectOf, typeName } from '../core/value.js';

function newNode() {
  return { terminal: false, children: new Map() };
}

function insertPath(root, segments) {
  let node = root;
  for (const seg of segments) {
    const k = keyOf(seg);
    if (!node.children.has(k)) node.children.set(k, { seg, node: newNode() });
    node = node.children.get(k).node;
  }
  node.terminal = true;
  node.children.clear();
}

/** The path tree of a paths operand, checked in the words of the builtin `name`. */
export function pathTree(name, paths) {
  if (typeName(paths) !== 'set' && typeName(paths) !== 'array') {
    throw operandTypeError(name, 2, paths, 'set', 'array');
  }
  const root = newNode();
  const items = typeName(paths) === 'set' ? paths.values() : paths;
  for (const item of items) {
    if (typeof item === 'string') insertPath(root, item.split('/'));
    else if (Array.isArray(item)) insertPath(root, item);
    else {
      const want = 'must be one of {set, array} containing string paths or array of path segments';
      throw operandError(name, 2, `${want} but got ${typeName(item)}`);
    }
  }
  return root;
}

function mergeNodes(a, b) {
  if (a === undefined) return b;
  if (b === undefined || a === b) return a;
  if (a.terminal || b.terminal) return { terminal: true, children: new Map() };
  const out = newNode();
  for (const [k, child] of a.children) out.children.set(k, child);
  for (const [k, child] of b.children) {
    const prev = out.children.get(k);
    out.children.set(k, { seg: child.seg, node: prev ? mergeNodes(prev.node, child.node) : child.node });
  }
  return out;
}

/** The child of `node` naming array index `i`: the number segment, the string segment, or both merged. */
export function indexChild(node, i) {
  const byNumber = node.children.get(keyOf(num(i)))?.node;
  const byString = node.children.get(keyOf(String(i)))?.node;
  return mergeNodes(byNumber, byString);
}

function filterValue(value, node) {
  if (node.terminal) return value;
  if (value instanceof RegoObject) {
    const pairs = [];
    for (const [k, v] of value.entries()) {
      const child = node.children.get(keyOf(k))?.node;
      if (child !== undefined) pairs.push([k, filterValue(v, child)]);
    }
    return objectOf(pairs);
  }
  if (Array.isArray(value)) {
    const items = [];
    value.forEach((v, i) => {
      const child = indexChild(node, i);
      if (child !== undefined) items.push(filterValue(v, child));
    });
    return arrayOf(items);
  }
  return value;
}

function jsonFilter(object, paths) {
  operandOf('json.filter', 1, object, 'object');
  const root = pathTree('json.filter', paths);
  if (root.terminal) return object;
  return filterValue(object, root);
}

defineBuiltin('json.filter', { fn: ([object, paths]) => jsonFilter(object, paths) });
