// L050-object-get-keys: object.get (a key or a path), object.keys. Its row is in DESIGN.md "Leaves".
//
// OPA's object.get (topdown/builtins.go: builtinObjectGet) reads a key, or walks a path of keys through
// nested objects and arrays (an array step is an integer index), answering the default when any step is
// absent or steps into a value that holds no such key; the empty path is the object itself. object.keys
// (builtinObjectKeys) is the set of the object's keys.

import { isInteger, toBigInt } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, setOf } from '../core/value.js';

function step(cur, key) {
  if (isObject(cur)) return cur.get(key);
  if (isArray(cur) && isNumber(key) && isInteger(key)) {
    const i = toBigInt(key);
    if (i >= 0n && i < BigInt(cur.length)) return cur[Number(i)];
  }
  return undefined;
}

defineBuiltin('object.get', {
  fn: ([obj, key, fallback]) => {
    operandOf('object.get', 1, obj, 'object');
    if (!isArray(key)) {
      const v = obj.get(key);
      return v === undefined ? fallback : v;
    }
    let cur = obj;
    for (const k of key) {
      cur = step(cur, k);
      if (cur === undefined) return fallback;
    }
    return cur;
  },
});

defineBuiltin('object.keys', {
  fn: ([obj]) => {
    operandOf('object.keys', 1, obj, 'object');
    return setOf(obj.keys());
  },
});
