// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// Both take one array operand, checked with operandOf so a wrong type is OPA's eval_type_error
// (`array.reverse: operand 1 must be array but got object`), which the evaluator then treats as
// DESIGN.md "Builtin errors" decides. array.reverse gives the elements in the opposite order.
// array.flatten splices each element that is itself an array into the result in its place, one
// level only: an array nested inside one of those stays as it is, and every non-array element
// stands as itself.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

defineBuiltin('array.reverse', {
  fn: ([xs]) => arrayOf([...operandOf('array.reverse', 1, xs, 'array')].reverse()),
});

defineBuiltin('array.flatten', {
  fn: ([xs]) => arrayOf(operandOf('array.flatten', 1, xs, 'array').flatMap((x) => (isArray(x) ? x : [x]))),
});
