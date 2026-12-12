// L051-object-remove-filter: object.remove, object.filter (top-level keys only).
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';
import { RegoObject, RegoSet, keyOf, objectOf } from '../core/value.js';

function keySet(name, keys) {
  operandOf(name, 2, keys, 'object', 'set', 'array');
  if (keys instanceof RegoObject) return new Set(keys.keys().map(keyOf));
  if (keys instanceof RegoSet) return new Set(keys.values().map(keyOf));
  return new Set(keys.map(keyOf));
}

function select(name, obj, keys, keep) {
  operandOf(name, 1, obj, 'object');
  const wanted = keySet(name, keys);
  return objectOf(obj.entries().filter(([k]) => wanted.has(keyOf(k)) === keep));
}

defineBuiltin('object.remove', {
  fn: ([obj, keys]) => select('object.remove', obj, keys, false),
});

defineBuiltin('object.filter', {
  fn: ([obj, keys]) => select('object.filter', obj, keys, true),
});
