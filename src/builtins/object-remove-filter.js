// L051-object-remove-filter: object.remove, object.filter. Its row is in DESIGN.md "Leaves".
//
// Both take an object and a collection of keys: an array or a set contributes its elements, an
// object contributes its own keys (its values play no part). The keys are compared by value, so
// any Rego value may name an entry, and 1 and 1.0 name the same one. Only the top level is
// touched: object.filter keeps the named entries whole, nested values included, and
// object.remove drops the named entries and keeps the rest whole. A key that names no entry is
// simply inert, and a repeated key changes nothing. The operand checks run in order: the object
// first, then the key collection.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, keyOf, objectOf } from '../core/value.js';

// The set of key identities named by the second operand of `name`, in keyOf() terms.
function namedKeys(name, operand) {
  operandOf(name, 2, operand, 'object', 'set', 'array');
  const keys = isObject(operand) ? operand.keys() : isArray(operand) ? operand : operand.values();
  return new Set(keys.map(keyOf));
}

function pick(name, [target, operand], keepNamed) {
  const object = operandOf(name, 1, target, 'object');
  const named = namedKeys(name, operand);
  return objectOf(object.entries().filter(([key]) => named.has(keyOf(key)) === keepNamed));
}

defineBuiltin('object.remove', { fn: (args) => pick('object.remove', args, false) });
defineBuiltin('object.filter', { fn: (args) => pick('object.filter', args, true) });
