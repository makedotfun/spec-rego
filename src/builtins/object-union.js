// L052-object-union: object.union, object.union_n (the recursive merge). Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/object.go (builtinObjectUnion, builtinObjectUnionN, mergeWithOverwrite, mergeOverwriteResolve,
// mergewithOverwriteInPlace); Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md).
// object.union checks two objects and merges them; object.union_n checks an array of objects and merges them so the
// last object wins, recursing where both values are objects. When a later object gives a key a non-object value, an
// earlier object value under that key is not merged into it: the key is frozen for the rest of the merge.

import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, compare, isArray, isObject, keyOf, objectOf } from '../core/value.js';

/** One key's value in the merge: objects stay open for merging, anything else is final. */
class Open {
  constructor(entries) {
    this.entries = entries;
    this.frozen = new Set();
  }
}

/** A copy of `value` as an Open object (OPA's copyIfObject): nested objects become fresh Open nodes, others stay. */
function opened(value) {
  if (!isObject(value)) return value;
  const entries = new Map();
  for (const [key, child] of value.entries()) entries.set(keyOf(key), { key, value: opened(child) });
  return new Open(entries);
}

/** The Rego value of an Open slot: objects back to RegoObject, other values unchanged. */
function closed(value) {
  if (!(value instanceof Open)) return value;
  const pairs = [];
  for (const slot of value.entries.values()) pairs.push([slot.key, closed(slot.value)]);
  return objectOf(pairs);
}

/** mergewithOverwriteInPlace: merge `source` into the Open node `dest` in place. */
function mergeInto(dest, source) {
  for (const [key, value] of source.entries()) {
    const id = keyOf(key);
    const slot = dest.entries.get(id);
    if (slot === undefined) {
      dest.entries.set(id, { key, value: opened(value) });
      continue;
    }
    if (slot.value instanceof Open && isObject(value)) {
      if (!dest.frozen.has(id)) mergeInto(slot.value, value);
    } else {
      dest.frozen.add(id);
    }
  }
}

/** mergeWithOverwrite: `left` merged with `right`, right winning conflicts (keys of left keep its spelling). */
function overwriteMerge(left, right) {
  const pairs = [];
  for (const [key, value] of left.entries()) {
    pairs.push([key, right.has(key) ? resolveConflict(value, right.get(key)) : value]);
  }
  for (const [key, value] of right.entries()) if (!left.has(key)) pairs.push([key, value]);
  return objectOf(pairs);
}

/** mergeOverwriteResolve: two objects merge recursively, anything else takes the right-hand value. */
function resolveConflict(left, right) {
  return isObject(left) && isObject(right) ? overwriteMerge(left, right) : right;
}

function objectUnion([left, right]) {
  if (!isObject(left)) throw operandTypeError('object.union', 1, left, 'object');
  if (!isObject(right)) throw operandTypeError('object.union', 2, right, 'object');
  if (left.size === 0) return right;
  if (right.size === 0 || compare(left, right) === 0) return left;
  return overwriteMerge(left, right);
}

function objectUnionN([objects]) {
  if (!isArray(objects)) throw operandTypeError('object.union_n', 1, objects, 'array');
  if (objects.length === 0) return EMPTY_OBJECT;
  for (const item of objects) {
    if (!isObject(item)) throw operandElementError('object.union_n', 1, objects, item, 'object');
  }
  if (objects.length === 1) return objects[0];
  const merged = new Open(new Map());
  for (let index = objects.length - 1; index >= 0; index -= 1) mergeInto(merged, objects[index]);
  return closed(merged);
}

defineBuiltin('object.union', { fn: objectUnion });
defineBuiltin('object.union_n', { fn: objectUnionN });
