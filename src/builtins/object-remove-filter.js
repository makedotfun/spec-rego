// L051-object-remove-filter: object.remove, object.filter. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/object.go (builtinObjectRemove, builtinObjectFilter, getObjectKeysParam) and v1/ast/term.go
// (filterObject); Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). Operand 1 must be
// an object; operand 2 is the key filter, an array, a set or an object whose own keys are the filter. An object
// filtered by an object of keys keeps the keys the filter names (the filter is all nulls, so every kept value stays
// whole); when the literal filter object holds fewer keys than the object, OPA iterates the filter and takes the
// key's spelling from it, and the object's own spelling otherwise (filterObject's object branch).

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, objectOf, setOf } from '../core/value.js';

/** getObjectKeysParam: the key values of operand 2 as a set. */
function keySet(name, operand) {
  if (isArray(operand)) return setOf(operand);
  if (isSet(operand)) return operand;
  if (isObject(operand)) return setOf(operand.keys());
  throw operandTypeError(name, 2, operand, 'object', 'set', 'array');
}

function objectRemove([object, keys]) {
  if (!isObject(object)) throw operandTypeError('object.remove', 1, object, 'object');
  const drop = keySet('object.remove', keys);
  const kept = [];
  for (const [key, value] of object.entries()) if (!drop.has(key)) kept.push([key, value]);
  return objectOf(kept);
}

function objectFilter([object, keys]) {
  if (!isObject(object)) throw operandTypeError('object.filter', 1, object, 'object');
  const keep = keySet('object.filter', keys);
  const pairs = [];
  if (object.size < keep.size) {
    for (const key of keep.values()) if (object.has(key)) pairs.push([key, object.get(key)]);
  } else {
    for (const [key, value] of object.entries()) if (keep.has(key)) pairs.push([key, value]);
  }
  return objectOf(pairs);
}

defineBuiltin('object.remove', { fn: objectRemove });
defineBuiltin('object.filter', { fn: objectFilter });
