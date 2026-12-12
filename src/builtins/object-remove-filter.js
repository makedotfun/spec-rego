// L051-object-remove-filter: object.remove, object.filter. Its row is in DESIGN.md "Leaves".
//
// OPA's object.remove(obj, keys) and object.filter(obj, keys) (topdown/object.go) copy obj without, or with only,
// the top-level keys that keys names. keys is a set of keys, an array of keys, or an object whose keys name them
// and whose values are ignored; a key may be any value, and a nested value is kept or dropped whole. Reaching
// inside a document is json.remove/json.filter's work (L062/L063), over JSON values. Neither argument changes:
// the result is built new, sharing untouched values with obj, as every value is frozen. The result's keys keep
// obj's spelling, since its entries are obj's own.
//
// Operand errors are OPA's words through core/operands.js: a first operand that is not an object, and a second
// that is none of object, set or array, are eval_type_error. Whether that stops the query or leaves the call
// undefined is the evaluator's (DESIGN.md "Builtin errors, strict and not").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isSet, keyOf, objectOf } from '../core/value.js';

/** The key ids (keyOf) a keys operand names: a set's elements, an array's elements, or an object's keys. */
function namedKeys(name, keys) {
  operandOf(name, 2, keys, 'object', 'set', 'array');
  const ids = new Set();
  const named = isSet(keys) || isArray(keys) ? keys : keys.keys();
  for (const key of named) ids.add(keyOf(key));
  return ids;
}

/** obj's entries whose key keys names (keep), or whose key it does not (remove), as a new object. */
function pick(name, obj, keys, keep) {
  operandOf(name, 1, obj, 'object');
  const ids = namedKeys(name, keys);
  const pairs = [];
  for (const [key, value] of obj.entries()) {
    if (ids.has(keyOf(key)) === keep) pairs.push([key, value]);
  }
  return objectOf(pairs);
}

defineBuiltin('object.remove', { fn: ([obj, keys]) => pick('object.remove', obj, keys, false) });
defineBuiltin('object.filter', { fn: ([obj, keys]) => pick('object.filter', obj, keys, true) });
