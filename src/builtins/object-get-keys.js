// L050-object-get-keys: object.get (a key or a path), object.keys. Its row is in DESIGN.md "Leaves".
//
// object.get answers the value under a key of any type, or the default when the key is absent. An array key is a
// path instead: each element steps into the value before it, an object by that key and an array by an integer
// index written with no exponent and at most 19 characters after its sign (1.0 indexes, 1e0 does not, as OPA's
// value lookup reads it), and a set by membership, answering the step itself when the set holds it; a step that
// cannot be taken, into a missing key, past an array's end or into a scalar, answers the default. The empty
// path answers the object itself. object.keys answers the set of the object's keys, in compare() order as every
// set iterates.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, isSet, setOf } from '../core/value.js';

function object(name, value) {
  if (!isObject(value)) throw operandTypeError(name, 1, value, 'object');
  return value;
}

// The array index a path element is, or null: an integer of integer value written with no exponent, at most 19
// characters after its sign (OPA's util.Atoi64, which the lookup reads the index with).
function indexOf(key) {
  if (!isNumber(key) || !/^-?[0-9]+(?:\.0+)?$/.test(key.text)) return null;
  if (key.text.replace(/^-/, '').length > 19) return null;
  return BigInt(key.text.split('.')[0]);
}

function get([value, key, fallback]) {
  const obj = object('object.get', value);
  if (!isArray(key)) return obj.has(key) ? obj.get(key) : fallback;
  let current = obj;
  for (const step of key) {
    if (isObject(current)) {
      if (!current.has(step)) return fallback;
      current = current.get(step);
    } else if (isArray(current)) {
      const index = indexOf(step);
      if (index === null || index < 0n || index >= BigInt(current.length)) return fallback;
      current = current[Number(index)];
    } else if (isSet(current)) {
      if (!current.has(step)) return fallback;
      current = step;
    } else return fallback;
  }
  return current;
}

defineBuiltin('object.get', { fn: get });
defineBuiltin('object.keys', { fn: ([value]) => setOf(object('object.keys', value).keys()) });
