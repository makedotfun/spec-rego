// L051-object-remove-filter: object.remove, object.filter. Semantics are OPA v1.23.0's: both work on the top
// level of the object only (nested paths are json.remove/json.filter's, not these). remove(obj, keys) drops the
// entries whose key is in keys; filter(obj, keys) keeps only those entries, whole. keys is a set or array of keys
// (any values, matched by value), or an object, of which only the top-level keys count and the values are ignored.
// Keys the object does not hold are ignored either way; duplicates in an array of keys collapse.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, keyOf, objectOf } from '../core/value.js';

// The key values of operand 2, as a set of their canonical keys.
function keySet(name, keys) {
  operandOf(name, 2, keys, 'object', 'set', 'array');
  const listed = isArray(keys) ? keys : isObject(keys) ? keys.keys() : keys.values();
  return new Set(listed.map(keyOf));
}

function pick(name, [obj, keys], keepListed) {
  operandOf(name, 1, obj, 'object');
  const listed = keySet(name, keys);
  return objectOf(obj.entries().filter(([k]) => listed.has(keyOf(k)) === keepListed));
}

defineBuiltin('object.remove', { fn: (args) => pick('object.remove', args, false) });
defineBuiltin('object.filter', { fn: (args) => pick('object.filter', args, true) });
