// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// OPA's array.reverse returns a new array with the elements in reverse order; the operand (a frozen array,
// DESIGN.md "Values") is never changed. array.flatten splices each element that is itself an array into the
// result in place of that element, exactly one level deep: an array nested inside a spliced array stays an
// element, and sets and objects are ordinary elements, never spliced. Both refuse a non-array operand with
// eval_type_error (`array.reverse: operand 1 must be array but got object`), through core/operands.js.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

function reverse([xs]) {
  operandOf('array.reverse', 1, xs, 'array');
  const out = [];
  for (let i = xs.length - 1; i >= 0; i -= 1) out.push(xs[i]);
  return arrayOf(out);
}

function flatten([xs]) {
  operandOf('array.flatten', 1, xs, 'array');
  const out = [];
  for (const x of xs) {
    if (isArray(x)) {
      for (const y of x) out.push(y);
    } else {
      out.push(x);
    }
  }
  return arrayOf(out);
}

defineBuiltin('array.reverse', { fn: reverse });
defineBuiltin('array.flatten', { fn: flatten });
