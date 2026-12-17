// L048-array-reverse-flatten: array.reverse and array.flatten. Both take one array and answer a
// new one: reverse with the elements back to front, flatten with each element that is itself an
// array replaced by its elements, one level only (OPA's builtinArrayFlatten): an array nested
// two deep stays an array in the answer.
// Objects and sets are elements like any other and are kept whole. A non-array operand is the
// type error OPA raises, in its words, named for the builtin that was called.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

function flattened(items) {
  const out = [];
  for (const item of items) {
    if (isArray(item)) out.push(...item);
    else out.push(item);
  }
  return out;
}

defineBuiltin('array.reverse', {
  fn: ([value]) => arrayOf([...operandOf('array.reverse', 1, value, 'array')].reverse()),
});
defineBuiltin('array.flatten', {
  fn: ([value]) => arrayOf(flattened(operandOf('array.flatten', 1, value, 'array'))),
});
