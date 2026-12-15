// L052-object-union: object.union, object.union_n (the recursive merge). Semantics are OPA v1.23.0's:
// union(a, b) merges two objects key by key; where both sides hold an object under the same key the merge
// recurses, otherwise the right side's value wins whole (arrays and sets are replaced, never merged).
// union_n(xs) folds union left to right over an array of objects, starting from {}; later objects win.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isObject, keyOf, objectOf } from '../core/value.js';

function merge(a, b) {
  const pairs = new Map();
  for (const [k, v] of a.entries()) pairs.set(keyOf(k), [k, v]);
  for (const [k, v] of b.entries()) {
    const prior = pairs.get(keyOf(k));
    if (prior !== undefined && isObject(prior[1]) && isObject(v)) pairs.set(keyOf(k), [k, merge(prior[1], v)]);
    else pairs.set(keyOf(k), [k, v]);
  }
  return objectOf([...pairs.values()]);
}

function objectUnion([a, b]) {
  operandOf('object.union', 1, a, 'object');
  operandOf('object.union', 2, b, 'object');
  return merge(a, b);
}

function objectUnionN([xs]) {
  operandOf('object.union_n', 1, xs, 'array');
  let result = objectOf([]);
  for (const x of xs) {
    if (!isObject(x)) throw operandElementError('object.union_n', 1, xs, x, 'object');
    result = merge(result, x);
  }
  return result;
}

defineBuiltin('object.union', { fn: objectUnion });
defineBuiltin('object.union_n', { fn: objectUnionN });
