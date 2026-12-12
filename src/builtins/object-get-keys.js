// L050-object-get-keys: `object.get` and `object.keys`. Its row is in DESIGN.md "Leaves".
//
// OPA's object.get (topdown/builtins.go: builtinObjectGet) reads a value out of an object, or a default
// when there is nothing to read. Its first operand must be an object; any other type is refused with
// `object.get: operand 1 must be object but got <type>` (eval_type_error). The second operand is a key
// or a path: an array is always a path, walked one step at a time from the object, and any other value
// is a single key, looked up by value (a key may be any value: a number, an array, an object, a set).
// A path step into an object looks its key up by value; a step into an array must be an integer number
// index within the array; a missing key, a step that is no index, an index out of range, or a step into
// anything else all give the default (the third operand), never an error. The empty path gives the
// object itself. The default is returned as it stands, whatever its type.
//
// OPA's object.keys (topdown/builtins.go: builtinObjectKeys) likewise refuses a non-object first
// operand (`object.keys: operand 1 must be object but got <type>`) and otherwise gives the set of the
// object's keys, each key as it stands; the empty object gives the empty set.

import { toBigInt } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, setOf } from '../core/value.js';

/** The value at `path` under `obj`, or `defaultValue` when any step of the path reads nothing. */
function walkPath(obj, path, defaultValue) {
  let current = obj;
  for (const step of path) {
    if (isObject(current)) {
      if (!current.has(step)) return defaultValue;
      current = current.get(step);
    } else if (isArray(current)) {
      if (!isNumber(step)) return defaultValue;
      const index = toBigInt(step);
      if (index === null || index < 0n || index >= BigInt(current.length)) return defaultValue;
      current = current[Number(index)]; // in range, so the bigint is a plain array index
    } else {
      return defaultValue;
    }
  }
  return current;
}

function objectGet([objArg, keyOrPath, defaultValue]) {
  const obj = operandOf('object.get', 1, objArg, 'object');
  if (isArray(keyOrPath)) return walkPath(obj, keyOrPath, defaultValue);
  return obj.has(keyOrPath) ? obj.get(keyOrPath) : defaultValue;
}

function objectKeys([objArg]) {
  const obj = operandOf('object.keys', 1, objArg, 'object');
  return setOf(obj.keys());
}

defineBuiltin('object.get', { fn: objectGet });
defineBuiltin('object.keys', { fn: objectKeys });
