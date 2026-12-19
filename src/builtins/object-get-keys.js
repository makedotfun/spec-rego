// L050-object-get-keys: object.get (a key or a path), object.keys.
// OPA's object.get and object.keys (topdown/object.go): object.keys returns a set of the
// object's top-level keys; object.get looks up a single key or walks an array path through
// nested objects, arrays (integer index), and sets (membership), returning the default if absent.

import { isInteger, toBigInt } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, isArray, isNumber, isObject, isSet, setOf } from '../core/value.js';

function stepPath(cur, seg) {
  if (isObject(cur)) return cur.get(seg);
  if (isArray(cur)) {
    if (!isNumber(seg) || !isInteger(seg)) return undefined;
    const idx = toBigInt(seg);
    if (idx < 0n || idx >= BigInt(cur.length)) return undefined;
    return cur[Number(idx)];
  }
  if (isSet(cur)) return cur.has(seg) ? seg : undefined;
  return undefined;
}

function builtinObjectGet([rawObj, key, def]) {
  const obj = operandOf('object.get', 1, rawObj, 'object');
  if (isArray(key)) {
    let cur = obj;
    for (const seg of key) {
      cur = stepPath(cur, seg);
      if (cur === undefined) return def;
    }
    return cur;
  }
  const val = obj.get(key);
  return val === undefined ? def : val;
}

function builtinObjectKeys([rawObj]) {
  const obj = operandOf('object.keys', 1, rawObj, 'object');
  return obj.size === 0 ? EMPTY_SET : setOf(obj.keys());
}

defineBuiltin('object.get', { fn: builtinObjectGet });
defineBuiltin('object.keys', { fn: builtinObjectKeys }); 
