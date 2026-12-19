// L051-object-remove-filter: object.remove, object.filter. Its row is in DESIGN.md "Leaves".
//
// OPA's object.remove answers the object without the named root keys, and object.filter the object with only
// those keys. The keys come as a set, an array, or an object whose own keys name them.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, keyOf, objectOf } from '../core/value.js';

function keysOf(name, value) {
  operandOf(name, 2, value, 'object', 'set', 'array');
  if (isObject(value)) return new Set(value.keys().map(keyOf));
  if (isSet(value)) return new Set(value.values().map(keyOf));
  if (isArray(value)) return new Set(value.map(keyOf));
  return new Set();
}

function pick(name, object, keys, keep) {
  operandOf(name, 1, object, 'object');
  const named = keysOf(name, keys);
  return objectOf(object.entries().filter(([key]) => named.has(keyOf(key)) === keep));
}

defineBuiltin('object.remove', { fn: ([object, keys]) => pick('object.remove', object, keys, false) });
defineBuiltin('object.filter', { fn: ([object, keys]) => pick('object.filter', object, keys, true) });
