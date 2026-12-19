// L050-object-get-keys: object.get and object.keys. Its row is in DESIGN.md "Leaves".
//
// OPA's object.get (topdown/builtins.go: builtinObjectGet) reads a key, or a path of keys given as an array,
// out of an object and answers the default where the key or any step of the path is missing: a step into an
// object is by key, into an array by an integer index, into a set by membership (the member itself), and into
// anything else the path ends at the default. An empty path is the object itself. object.keys
// (builtinObjectKeys) is the set of an object's keys.

import { toBigInt } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, isSet, setOf } from '../core/value.js';

// The value one step of a path reaches from `current` by `key`, or undefined where there is none. A Rego
// value is never undefined, so undefined says the step is missing.
function step(current, key) {
  if (isObject(current)) return current.has(key) ? current.get(key) : undefined;
  if (isArray(current)) {
    if (!isNumber(key)) return undefined;
    const index = toBigInt(key);
    if (index === null || index < 0n || index >= BigInt(current.length)) return undefined;
    return current[Number(index)];
  }
  if (isSet(current)) return current.has(key) ? key : undefined;
  return undefined;
}

defineBuiltin('object.get', {
  fn: ([object, key, fallback]) => {
    operandOf('object.get', 1, object, 'object');
    if (!isArray(key)) {
      const value = step(object, key);
      return value === undefined ? fallback : value;
    }
    let current = object;
    for (const part of key) {
      current = step(current, part);
      if (current === undefined) return fallback;
    }
    return current;
  },
});

defineBuiltin('object.keys', {
  fn: ([object]) => {
    operandOf('object.keys', 1, object, 'object');
    return setOf(object.keys());
  },
});
