// L050-object-get-keys: object.get (a key or a path), object.keys.
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';
import { RegoObject, RegoSet, isNumber, setOf } from '../core/value.js';
import { toBigInt } from '../core/number.js';

const MISSING = Symbol('missing');

function step(current, key) {
  if (current instanceof RegoObject) {
    return current.has(key) ? current.get(key) : MISSING;
  }
  if (Array.isArray(current)) {
    if (!isNumber(key)) return MISSING;
    const n = toBigInt(key);
    if (n === null || n < 0n || n >= BigInt(current.length)) return MISSING;
    return current[Number(n)];
  }
  if (current instanceof RegoSet) return current.has(key) ? key : MISSING;
  return MISSING;
}

defineBuiltin('object.get', {
  fn: ([obj, key, fallback]) => {
    operandOf('object.get', 1, obj, 'object');
    if (!Array.isArray(key)) return obj.has(key) ? obj.get(key) : fallback;
    let current = obj;
    for (const segment of key) {
      current = step(current, segment);
      if (current === MISSING) return fallback;
    }
    return current;
  },
});

defineBuiltin('object.keys', {
  fn: ([obj]) => {
    operandOf('object.keys', 1, obj, 'object');
    return setOf(obj.keys());
  },
});
