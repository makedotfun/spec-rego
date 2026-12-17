// L052-object-union: object.union, object.union_n (the recursive merge). Its row is in
// DESIGN.md "Leaves".
//
// OPA v1.23.0's object union (topdown/object.go builtinObjectUnion/builtinObjectUnionN
// over the ast object union): an asymmetric recursive merge. A key only on one side
// stands as it is; a key on both sides whose values are both objects merges those
// values the same way, however deep; any other conflict is won by the right-hand
// value whole, so an object replaces a scalar and a scalar replaces an object, and
// arrays and sets are replaced, never merged. Keys may be any value and match by
// value (1 and 1.0 are one key, keeping the left key's spelling, as objectOf does).
// object.union_n folds that merge over an array of objects from left to right, so a
// later object wins over an earlier one; an empty array gives the empty object.
// A wrong operand type is eval_type_error in OPA's words: operand 1 before operand 2
// for object.union, and for object.union_n the array first, then its elements in
// array order. Whether the error is fatal is the evaluator's strict switch.

import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, objectOf } from '../core/value.js';

// The merged value of a key held by both sides: two objects merge, else the right wins.
function mergeValues(left, right) {
  return isObject(left) && isObject(right) ? mergeObjects(left, right) : right;
}

// object.union of two objects already known to be objects.
function mergeObjects(left, right) {
  const pairs = [];
  for (const [key, value] of left.entries()) {
    pairs.push([key, right.has(key) ? mergeValues(value, right.get(key)) : value]);
  }
  for (const [key, value] of right.entries()) {
    if (!left.has(key)) pairs.push([key, value]);
  }
  return objectOf(pairs);
}

function objectUnion([a, b]) {
  if (!isObject(a)) throw operandTypeError('object.union', 1, a, 'object');
  if (!isObject(b)) throw operandTypeError('object.union', 2, b, 'object');
  return mergeObjects(a, b);
}

function objectUnionN([value]) {
  if (!isArray(value)) throw operandTypeError('object.union_n', 1, value, 'array');
  let result = objectOf();
  for (const elem of value) {
    if (!isObject(elem)) throw operandElementError('object.union_n', 1, value, elem, 'object');
    result = mergeObjects(result, elem);
  }
  return result;
}

defineBuiltin('object.union', { fn: objectUnion });
defineBuiltin('object.union_n', { fn: objectUnionN });
