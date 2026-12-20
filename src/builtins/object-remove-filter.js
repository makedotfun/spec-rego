// L051 w3: object.remove and object.filter builtins.
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet, objectOf } from '../core/value.js';
import { operandOf } from '../core/operands.js';

// The keys operand is an array or set of keys, or an object whose
// top-level keys are the keys; object values are ignored (OPA semantics,
// so there is no nested removal/filter spec for these builtins).
function keyList(keys) {
  if (isArray(keys)) {
    return [...keys];
  }
  if (isSet(keys)) {
    return [...keys.values()];
  }
  if (isObject(keys)) {
    return [...keys.keys()];
  }
  return [];
}

function containsKey(list, key) {
  return list.some((candidate) => equal(candidate, key));
}

defineBuiltin('object.remove', {
  fn: ([obj, keys]) => {
    operandOf('object.remove', 1, obj, 'object');
    operandOf('object.remove', 2, keys, 'array', 'object', 'set');
    const drop = keyList(keys);
    const pairs = [];
    for (const [key, value] of obj.entries()) {
      if (!containsKey(drop, key)) {
        pairs.push([key, value]);
      }
    }
    return objectOf(pairs);
  },
});

defineBuiltin('object.filter', {
  fn: ([obj, keys]) => {
    operandOf('object.filter', 1, obj, 'object');
    operandOf('object.filter', 2, keys, 'array', 'object', 'set');
    const keep = keyList(keys);
    const pairs = [];
    for (const [key, value] of obj.entries()) {
      if (containsKey(keep, key)) {
        pairs.push([key, value]);
      }
    }
    return objectOf(pairs);
  },
});
