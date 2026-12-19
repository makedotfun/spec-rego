// L052 w3: object.union and object.union_n builtins.
import { defineBuiltin } from '../core/registry.js';
import { isObject, objectOf } from '../core/value.js';
import { operandElementError, operandOf } from '../core/operands.js';

// Asymmetric recursive union: keys only in one side are kept, nested
// objects present on both sides merge recursively, and every other
// conflict is resolved in favour of the right-hand object.
function unionObjects(left, right) {
  const pairs = [];
  for (const [key, leftValue] of left.entries()) {
    if (right.has(key)) {
      const rightValue = right.get(key);
      if (isObject(leftValue) && isObject(rightValue)) {
        pairs.push([key, unionObjects(leftValue, rightValue)]);
      } else {
        pairs.push([key, rightValue]);
      }
    } else {
      pairs.push([key, leftValue]);
    }
  }
  for (const [key, rightValue] of right.entries()) {
    if (!left.has(key)) {
      pairs.push([key, rightValue]);
    }
  }
  return objectOf(pairs);
}

defineBuiltin('object.union', {
  fn: ([left, right]) => {
    operandOf('object.union', 1, left, 'object');
    operandOf('object.union', 2, right, 'object');
    return unionObjects(left, right);
  },
});

defineBuiltin('object.union_n', {
  fn: ([objects]) => {
    operandOf('object.union_n', 1, objects, 'array');
    let result = objectOf([]);
    for (let index = 0; index < objects.length; index += 1) {
      const element = objects[index];
      if (!isObject(element)) {
        throw operandElementError('object.union_n', 1, objects, element, 'object');
      }
      result = unionObjects(result, element);
    }
    return result;
  },
});
