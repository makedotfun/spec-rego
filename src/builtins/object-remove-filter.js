// L051-object-remove-filter: object.remove, object.filter. Its row is in DESIGN.md "Leaves".
//
// Both take an object and a collection of keys (a set, an array, or an object, whose keys are the keys):
// object.remove answers the object without those top-level keys, object.filter the object with only
// those top-level keys. Keys of any type match by value, a key the object does not have is ignored, an
// empty collection removes nothing (filter: keeps nothing), and the input is never mutated. A wrong
// operand type is eval_type_error in OPA's words, the keys operand naming the three collection types in
// OPA's order; strict mode raises it, non-strict leaves the call undefined (DESIGN.md "Builtin errors").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, keyOf, objectOf } from '../core/value.js';

function keysOf(name, [obj, keys]) {
  operandOf(name, 1, obj, 'object');
  operandOf(name, 2, keys, 'object', 'set', 'array');
  const wanted = new Set();
  if (isArray(keys)) for (const k of keys) wanted.add(keyOf(k));
  else if (isObject(keys)) for (const k of keys.keys()) wanted.add(keyOf(k));
  else for (const k of keys.values()) wanted.add(keyOf(k));
  return [obj, wanted];
}

function remove(args) {
  const [obj, wanted] = keysOf('object.remove', args);
  return objectOf(obj.entries().filter(([k]) => !wanted.has(keyOf(k))));
}

function filter(args) {
  const [obj, wanted] = keysOf('object.filter', args);
  return objectOf(obj.entries().filter(([k]) => wanted.has(keyOf(k))));
}

defineBuiltin('object.remove', { fn: remove });
defineBuiltin('object.filter', { fn: filter });
