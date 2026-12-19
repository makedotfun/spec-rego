// L050-object-get-keys: object.get (a key or a path), object.keys. Its row is in DESIGN.md "Leaves".
//
// object.get(object, key, default) answers the value under `key`, or `default` when there is none. When `key`
// is an array it is a path: each element steps into the current value, an object by key, an array by integer
// index, a set by membership (the element itself); a step that cannot be taken answers `default`.
// object.keys answers the set of the object's keys. A non-object first operand is the eval_type_error
// `<name>: operand 1 must be object but got <type>`.

import { operandOf } from '../core/operands.js';
import { isInteger, toBigInt } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, isSet, setOf } from '../core/value.js';

function step(value, key) {
  if (isObject(value)) return value.get(key);
  if (isArray(value) && isNumber(key) && isInteger(key)) {
    const i = toBigInt(key);
    return i >= 0n && i < BigInt(value.length) ? value[Number(i)] : undefined;
  }
  if (isSet(value) && value.has(key)) return key;
  return undefined;
}

function get([object, key, fallback]) {
  operandOf('object.get', 1, object, 'object');
  if (!isArray(key)) {
    const value = object.get(key);
    return value === undefined ? fallback : value;
  }
  let value = object;
  for (const part of key) {
    value = step(value, part);
    if (value === undefined) return fallback;
  }
  return value;
}

function keys([object]) {
  operandOf('object.keys', 1, object, 'object');
  return setOf(object.keys());
}

defineBuiltin('object.get', { fn: get });
defineBuiltin('object.keys', { fn: keys });
