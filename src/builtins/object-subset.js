// L053-object-subset: object.subset. Its row is in DESIGN.md "Leaves".
//
// OPA's object.subset (topdown/builtins.go: builtinObjectSubset over ast.Compare's subset): whether the
// second operand is contained in the first. Objects contain recursively, key by key; sets and arrays are
// read as collections of elements, an element of the second contained when some element of the first
// contains it (for scalars, when it equals one); anything else is contained only by an equal value.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

const elements = (v) => (isArray(v) ? v : isSet(v) ? v.values() : null);

function subset(a, b) {
  if (isObject(a) && isObject(b)) {
    return b.entries().every(([k, v]) => a.has(k) && subset(a.get(k), v));
  }
  if (isSet(a) && isSet(b)) return b.values().every((v) => a.has(v));
  const ea = elements(a);
  const eb = elements(b);
  if (ea !== null && eb !== null) {
    return eb.every((v) => ea.some((u) => subset(u, v)));
  }
  return equal(a, b);
}

defineBuiltin('object.subset', {
  fn: ([a, b]) => {
    operandOf('object.subset', 1, a, 'array', 'object', 'set');
    operandOf('object.subset', 2, b, 'array', 'object', 'set');
    return subset(a, b);
  },
});
