// L052-object-union: object.union, object.union_n (the recursive merge; the right value wins a conflict
// unless both values are objects, which merge recursively).
import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandElementError } from '../core/operands.js';
import { RegoObject, objectOf } from '../core/value.js';

function merge(a, b) {
  const pairs = [];
  const rightKeys = b.keys();
  for (const [k, v] of a.entries()) {
    if (!b.has(k)) pairs.push([k, v]);
  }
  for (const k of rightKeys) {
    const right = b.get(k);
    const left = a.has(k) ? a.get(k) : undefined;
    const bothObjects = left instanceof RegoObject && right instanceof RegoObject;
    pairs.push([k, bothObjects ? merge(left, right) : right]);
  }
  return objectOf(pairs);
}

defineBuiltin('object.union', {
  fn: ([a, b]) => {
    operandOf('object.union', 1, a, 'object');
    operandOf('object.union', 2, b, 'object');
    return merge(a, b);
  },
});

defineBuiltin('object.union_n', {
  fn: ([arr]) => {
    operandOf('object.union_n', 1, arr, 'array');
    let result = objectOf();
    for (const el of arr) {
      if (!(el instanceof RegoObject)) {
        throw operandElementError('object.union_n', 1, arr, el, 'object');
      }
      result = merge(result, el);
    }
    return result;
  },
});
