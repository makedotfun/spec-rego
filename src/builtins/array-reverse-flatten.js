// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// OPA's array.reverse (topdown/builtins.go: builtinArrayReverse) answers the array's elements in reverse
// order. array.flatten (builtinArrayFlatten) flattens one level: each element that is itself an array is
// replaced by its elements, and every other element stands as it is, so [[1, [2]], 3] flattens to
// [1, [2], 3], never deeper. Either operand that is not an array is refused with eval_type_error
// `<name>: operand 1 must be array but got <type>`.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

function arrayOfOperand(name, value) {
  if (!isArray(value)) throw operandTypeError(name, 1, value, 'array');
  return value;
}

function reverse([value]) {
  return arrayOf([...arrayOfOperand('array.reverse', value)].reverse());
}

function flatten([value]) {
  const out = [];
  for (const item of arrayOfOperand('array.flatten', value)) {
    if (isArray(item)) out.push(...item);
    else out.push(item);
  }
  return arrayOf(out);
}

defineBuiltin('array.reverse', { fn: reverse });
defineBuiltin('array.flatten', { fn: flatten });
