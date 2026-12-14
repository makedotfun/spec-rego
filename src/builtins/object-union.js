// L052-object-union: object.union, object.union_n (the recursive merge).

import { operandElementError, operandOf } from "../core/operands.js";
import { defineBuiltin } from "../core/registry.js";
import { EMPTY_OBJECT, isObject, objectOf } from "../core/value.js";

function unionObjects(left, right) {
  if (left.size === 0) return right;
  if (right.size === 0) return left;
  const pairs = [...left.entries()];
  for (const [key, rightVal] of right.entries()) {
    const leftVal = left.get(key);
    const merged = isObject(leftVal) && isObject(rightVal)
      ? unionObjects(leftVal, rightVal)
      : rightVal;
    pairs.push([key, merged]);
  }
  return objectOf(pairs);
}

defineBuiltin("object.union", {
  fn: ([left, right]) => unionObjects(
    operandOf("object.union", 1, left, "object"),
    operandOf("object.union", 2, right, "object"),
  ),
});

defineBuiltin("object.union_n", {
  fn: ([objects]) => {
    const list = operandOf("object.union_n", 1, objects, "array");
    let acc = EMPTY_OBJECT;
    for (const item of list) {
      if (!isObject(item)) {
        throw operandElementError("object.union_n", 1, list, item, "object");
      }
      acc = unionObjects(acc, item);
    }
    return acc;
  },
});
