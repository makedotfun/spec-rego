// L051-object-remove-filter: object.remove and object.filter. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's builtinObjectRemove / builtinObjectFilter (v1/topdown/object.go): both take an object and a
// collection of keys -- an array or a set of keys, or an object whose keys alone are the keys, its values
// ignored however deeply nested they are. Only the top level is touched: object.remove({"a": {"b": {"c": 2}},
// "x": 123}, {"a": {"b": {"foo": "bar"}}}) is {"x": 123}, and object.filter keeps a kept key's value whole.
// (Walking nested paths is json.remove / json.filter's work, not these.) Keys may be any value and match by
// value, as core/value.js holds them, so 1 and 1.0 are one key and [[7]] is a key like any other; a key the
// object does not hold is simply absent from the result, and duplicates in an array of keys change nothing.
// The operand object is never changed: the result is a new object of the surviving entries, so calling either
// builtin twice on one object answers the same each time.
//
// A wrong operand is refused in OPA's words, operand 1 checked before operand 2: `object.filter: operand 1
// must be object but got array`, `object.remove: operand 2 must be one of {object, set, array} but got
// string`. Whether that error stops the query (strict) or only leaves the call undefined is the evaluator's
// business, so this always throws it (DESIGN.md "Errors").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, keyOf, objectOf } from '../core/value.js';

// The canonical keys of the keys operand: an object's keys, a set's elements or an array's elements.
function wantedKeys(keys) {
  const list = isObject(keys) ? keys.keys() : isArray(keys) ? keys : keys.values();
  return new Set(list.map((key) => keyOf(key)));
}

// The object of the entries whose key is (`keep`) or is not among the keys operand's keys.
function pick(name, keep, [object, keys]) {
  operandOf(name, 1, object, 'object');
  operandOf(name, 2, keys, 'object', 'set', 'array');
  const wanted = wantedKeys(keys);
  return objectOf(object.entries().filter(([key]) => wanted.has(keyOf(key)) === keep));
}

defineBuiltin('object.remove', { fn: (args) => pick('object.remove', false, args) });
defineBuiltin('object.filter', { fn: (args) => pick('object.filter', true, args) });
