// L052-object-union: object.union, object.union_n (the recursive merge). Its row is in DESIGN.md "Leaves".
//
// OPA's object.union merges two objects recursively: where both sides hold an object under one key those
// objects merge, and everywhere else the right side's value stands. object.union_n folds that merge over an
// array of objects from left to right.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isObject, keyOf, objectOf } from '../core/value.js';

function merge(left, right) {
  const entries = new Map(left.entries().map(([key, value]) => [keyOf(key), [key, value]]));
  for (const [key, value] of right.entries()) {
    const existing = entries.get(keyOf(key));
    if (existing === undefined) entries.set(keyOf(key), [key, value]);
    else if (isObject(existing[1]) && isObject(value)) entries.set(keyOf(key), [existing[0], merge(existing[1], value)]);
    else entries.set(keyOf(key), [existing[0], value]);
  }
  return objectOf([...entries.values()]);
}

defineBuiltin('object.union', {
  fn: ([left, right]) => merge(
    operandOf('object.union', 1, left, 'object'),
    operandOf('object.union', 2, right, 'object'),
  ),
});

defineBuiltin('object.union_n', {
  fn: ([value]) => {
    operandOf('object.union_n', 1, value, 'array');
    let result = objectOf();
    for (const item of value) {
      if (!isObject(item)) throw operandElementError('object.union_n', 1, value, item, 'object');
      result = merge(result, item);
    }
    return result;
  },
});
