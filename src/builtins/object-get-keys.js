// L050-object-get-keys: object.get (a key or a path), object.keys. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/object.go (builtinObjectGet, builtinObjectKeys); Open Policy Agent is copyright The OPA Authors,
// Apache License 2.0 (NOTICE.md). object.get checks operand 1 is an object, reads `path` as a single key unless it
// is an array (then each element steps into the value, an array by integer index, a set or object by member), and
// returns `default` when a step finds nothing; a stored null is a value, not a miss. object.keys is the set of keys.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, isArray, isObject, setOf } from '../core/value.js';
import { valueStep } from '../eval/eval/lookup.js';

function objectGet([object, path, fallback]) {
  if (!isObject(object)) throw operandTypeError('object.get', 1, object, 'object');
  if (!isArray(path)) {
    const found = object.get(path);
    return found === undefined ? fallback : found;
  }
  let at = object;
  for (const key of path) {
    at = valueStep(at, key);
    if (at === undefined) return fallback;
  }
  return at;
}

function objectKeys([object]) {
  if (!isObject(object)) throw operandTypeError('object.keys', 1, object, 'object');
  return object.size === 0 ? EMPTY_SET : setOf(object.keys());
}

defineBuiltin('object.get', { fn: objectGet });
defineBuiltin('object.keys', { fn: objectKeys });
