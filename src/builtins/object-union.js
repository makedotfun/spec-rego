// L052-object-union: object.union, object.union_n (the recursive merge).
// OPA's object.union and object.union_n (topdown/object.go): merges objects left-to-right;
// when both sides hold an object under the same key, merges them recursively; otherwise the
// right-hand value wins (arrays, sets, and scalars are replaced, not merged).

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, isObject, keyOf, objectOf } from '../core/value.js';

function mergeTwo(left, right) {
  if (left.size === 0) return right;
  if (right.size === 0) return left;
  const merged = new Map();
  for (const [k, v] of left.entries()) merged.set(keyOf(k), [k, v]);
  for (const [k, rv] of right.entries()) {
    const id = keyOf(k);
    const prev = merged.get(id);
    if (prev !== undefined && isObject(prev[1]) && isObject(rv)) {
      merged.set(id, [k, mergeTwo(prev[1], rv)]);
    } else {
      merged.set(id, [k, rv]);
    }
  }
  return objectOf([...merged.values()]);
}

function builtinObjectUnion([a, b]) {
  return mergeTwo(operandOf('object.union', 1, a, 'object'), operandOf('object.union', 2, b, 'object'));
}

function builtinObjectUnionN([arr]) {
  const items = operandOf('object.union_n', 1, arr, 'array');
  for (const item of items) {
    if (!isObject(item)) throw operandElementError('object.union_n', 1, items, item, 'object');
  }
  if (items.length === 0) return EMPTY_OBJECT;
  let acc = items[0];
  for (let i = 1; i < items.length; i++) acc = mergeTwo(acc, items[i]);
  return acc;
}

defineBuiltin('object.union', { fn: builtinObjectUnion });
defineBuiltin('object.union_n', { fn: builtinObjectUnionN });
