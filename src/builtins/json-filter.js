// L062-json-filter: json.filter. Its row is in DESIGN.md "Leaves".
//
// OPA's json.filter answers the object holding only the named paths, each path a slash-separated string or
// an array of segments. Arrays along a path keep the elements the paths name, in order.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isString, keyOf, objectOf, typeName } from '../core/value.js';

function trieOf(name, paths) {
  operandOf(name, 2, paths, 'set', 'array');
  const items = isArray(paths) ? paths : paths.values();
  const root = { terminal: false, children: new Map() };
  for (const item of items) {
    let segments;
    if (isString(item)) segments = item === '' ? [] : item.split('/');
    else if (isArray(item)) segments = item;
    else throw operandError(name, 2, `must be one of {set, array} containing string paths or array of path segments but got ${typeName(item)}`);
    let node = root;
    for (const segment of segments) {
      const key = keyOf(segment);
      if (!node.children.has(key)) node.children.set(key, { segment, node: { terminal: false, children: new Map() } });
      node = node.children.get(key).node;
    }
    node.terminal = true;
  }
  return root;
}

function childFor(node, key, index) {
  return node.children.get(keyOf(key))?.node
    ?? (index === undefined ? undefined : node.children.get(keyOf(String(index)))?.node);
}

function filter(value, node) {
  if (node.terminal) return value;
  if (isObject(value)) {
    const entries = [];
    for (const [key, item] of value.entries()) {
      const child = childFor(node, key);
      if (child !== undefined) entries.push([key, filter(item, child)]);
    }
    return objectOf(entries);
  }
  if (isArray(value)) {
    const items = [];
    value.forEach((item, index) => {
      const child = childFor(node, String(index), index);
      if (child !== undefined) items.push(filter(item, child));
    });
    return arrayOf(items);
  }
  return value;
}

defineBuiltin('json.filter', {
  fn: ([object, paths]) => {
    operandOf('json.filter', 1, object, 'object');
    return filter(object, trieOf('json.filter', paths));
  },
});
