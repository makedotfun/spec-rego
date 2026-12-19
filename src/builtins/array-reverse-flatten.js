// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// array.reverse answers the array's elements in reverse order. array.flatten answers the array with each
// element that is itself an array replaced by its elements, one level only: [[1, [2]], 3] flattens to
// [1, [2], 3]. A non-array operand is the eval_type_error `<name>: operand 1 must be array but got <type>`.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

function reverse([value]) {
  operandOf('array.reverse', 1, value, 'array');
  return arrayOf([...value].reverse());
}

function flatten([value]) {
  operandOf('array.flatten', 1, value, 'array');
  const out = [];
  for (const item of value) {
    if (isArray(item)) out.push(...item);
    else out.push(item);
  }
  return arrayOf(out);
}

defineBuiltin('array.reverse', { fn: reverse });
defineBuiltin('array.flatten', { fn: flatten });
