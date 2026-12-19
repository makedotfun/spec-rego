// L051-object-remove-filter: object.remove, object.filter.
// OPA's object.remove and object.filter (topdown/object.go): removes or retains top-level keys
// of an object given an object (by its keys), set, or array of keys.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, isArray, isSet, keyOf, objectOf } from '../core/value.js';

function keySetFrom(keys) {
  const seen = new Set();
  if (isArray(keys) || isSet(keys)) {
    for (const k of keys) seen.add(keyOf(k));
  } else {
    for (const [k] of keys.entries()) seen.add(keyOf(k));
  }
  return seen;
}

function filterOrRemove(name, [rawObj, rawKeys], keep) {
  const obj = operandOf(name, 1, rawObj, 'object');
  const keys = operandOf(name, 2, rawKeys, 'object', 'set', 'array');
  if (obj.size === 0) return EMPTY_OBJECT;
  const target = keySetFrom(keys);
  const out = [];
  for (const [k, v] of obj.entries()) {
    if (target.has(keyOf(k)) === keep) out.push([k, v]);
  }
  return out.length === 0 ? EMPTY_OBJECT : objectOf(out);
}

defineBuiltin('object.remove', { fn: (args) => filterOrRemove('object.remove', args, false) });
defineBuiltin('object.filter', { fn: (args) => filterOrRemove('object.filter', args, true) });
