// L051-object-remove-filter: object.remove, object.filter. Its row is in DESIGN.md "Leaves".
//
// Both take an object and a collection of keys: an object (its keys), a set (its elements) or an array (its
// elements). object.remove answers the object without those keys; object.filter answers the object with only
// those keys that it has. Keys match by value. Operand errors are OPA's: `<name>: operand 1 must be object
// but got <type>` and `<name>: operand 2 must be one of {object, set, array} but got <type>`.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, objectOf, setOf } from '../core/value.js';

function keySet(name, value) {
  operandOf(name, 2, value, 'object', 'set', 'array');
  if (isObject(value)) return setOf(value.keys());
  if (isArray(value)) return setOf(value);
  return value;
}

function pick(name, [object, keys], keep) {
  operandOf(name, 1, object, 'object');
  const wanted = keySet(name, keys);
  return objectOf(object.entries().filter(([k]) => wanted.has(k) === keep));
}

defineBuiltin('object.remove', { fn: (args) => pick('object.remove', args, false) });
defineBuiltin('object.filter', { fn: (args) => pick('object.filter', args, true) });
