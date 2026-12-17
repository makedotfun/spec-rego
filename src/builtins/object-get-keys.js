// L050-object-get-keys: object.get (a key or a path), object.keys.

import { operandOf } from '../core/operands.js';
import { toBigInt } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, setOf } from '../core/value.js';

function objectGet(args) {
  const obj = operandOf('object.get', 1, args[0], 'object');
  const key = args[1];
  const fallback = args[2];
  if (!isArray(key)) {
    return obj.has(key) ? obj.get(key) : fallback;
  }
  let current = obj;
  for (const step of key) {
    if (isObject(current)) {
      if (!current.has(step)) return fallback;
      current = current.get(step);
    } else if (isArray(current)) {
      if (!isNumber(step)) return fallback;
      const index = toBigInt(step);
      if (index === null || index < 0n || index >= BigInt(current.length)) return fallback;
      current = current[Number(index)];
    } else {
      return fallback;
    }
  }
  return current;
}

function objectKeys(args) {
  const obj = operandOf('object.keys', 1, args[0], 'object');
  return setOf(obj.keys());
}

defineBuiltin('object.get', { fn: objectGet });
defineBuiltin('object.keys', { fn: objectKeys });
