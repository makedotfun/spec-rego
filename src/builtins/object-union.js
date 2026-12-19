// L052-object-union: object.union, object.union_n (the recursive merge). Its row is in DESIGN.md "Leaves".
//
// object.union(a, b) merges two objects recursively: a key in both whose values are both objects merges those
// values the same way, and otherwise b's value stands. object.union_n folds that merge over an array of
// objects, left to right, starting from the empty object. Operand errors are OPA's: `object.union: operand
// <pos> must be object but got <type>`, `object.union_n: operand 1 must be array but got <type>` and, for a
// non-object element, `object.union_n: operand 1 must be array of objects but got array containing <type>`.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, isObject, objectOf } from '../core/value.js';

function merge(a, b) {
  const pairs = [];
  for (const [k, v] of a.entries()) {
    const other = b.get(k);
    if (other === undefined) pairs.push([k, v]);
    else if (isObject(v) && isObject(other)) pairs.push([k, merge(v, other)]);
  }
  for (const [k, v] of b.entries()) {
    const mine = a.get(k);
    if (mine === undefined || !isObject(mine) || !isObject(v)) pairs.push([k, v]);
  }
  return objectOf(pairs);
}

function union([a, b]) {
  operandOf('object.union', 1, a, 'object');
  operandOf('object.union', 2, b, 'object');
  return merge(a, b);
}

function unionN([value]) {
  operandOf('object.union_n', 1, value, 'array');
  let out = EMPTY_OBJECT;
  for (const item of value) {
    if (!isObject(item)) throw operandElementError('object.union_n', 1, value, item, 'object');
    out = merge(out, item);
  }
  return out;
}

defineBuiltin('object.union', { fn: union });
defineBuiltin('object.union_n', { fn: unionN });
