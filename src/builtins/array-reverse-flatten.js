// L048-array-reverse-flatten: array.reverse, array.flatten.
// OPA's array.reverse and array.flatten (topdown/array.go): reverse returns a reversed copy;
// flatten flattens one level of nested arrays.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

function builtinArrayReverse([raw]) {
  const arr = operandOf('array.reverse', 1, raw, 'array');
  return arrayOf([...arr].reverse());
}

function builtinArrayFlatten([raw]) {
  const arr = operandOf('array.flatten', 1, raw, 'array');
  const out = [];
  for (const item of arr) {
    if (isArray(item)) {
      for (const inner of item) out.push(inner);
    } else {
      out.push(item);
    }
  }
  return arrayOf(out);
}

defineBuiltin('array.reverse', { fn: builtinArrayReverse });
defineBuiltin('array.flatten', { fn: builtinArrayFlatten });
