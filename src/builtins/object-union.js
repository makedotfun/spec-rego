// L052-object-union: object.union, object.union_n (the recursive merge). Its row is in DESIGN.md "Leaves".
//
// OPA's object.union (topdown/object.go: builtinObjectUnion, mergeObjects) merges two objects recursively:
// a key present in both keeps the right-hand value, except when both values are themselves objects, in which
// case they merge the same way. Keys may be any value and match by value (1 and 1.0 are one key; the left
// spelling of an equal key stands, as objectOf keeps the first key). object.union_n folds object.union over
// an array of objects from the left, starting from the empty object, so later objects win conflicts.
// A wrong operand type is eval_type_error in OPA's words, built by core/operands.js.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isObject, objectOf } from '../core/value.js';

function merge(a, b) {
  const pairs = [...a.entries()];
  for (const [key, value] of b.entries()) {
    const existing = a.get(key);
    pairs.push([key, isObject(existing) && isObject(value) ? merge(existing, value) : value]);
  }
  return objectOf(pairs);
}

function objectUnion([a, b]) {
  operandOf('object.union', 1, a, 'object');
  operandOf('object.union', 2, b, 'object');
  return merge(a, b);
}

function objectUnionN([xs]) {
  operandOf('object.union_n', 1, xs, 'array');
  let result = objectOf();
  for (const x of xs) {
    if (!isObject(x)) throw operandElementError('object.union_n', 1, xs, x, 'object');
    result = merge(result, x);
  }
  return result;
}

defineBuiltin('object.union', { fn: objectUnion });
defineBuiltin('object.union_n', { fn: objectUnionN });
