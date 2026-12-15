// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// array.reverse answers the elements in the opposite order, a new array; the operand is not
// touched. array.flatten splices each element that is itself an array into the result, one
// level only: a nested array inside an element stays whole, and a non-array element stands as
// it is, whatever its type. Elements keep their own values and spellings either way. Any
// other operand is the operand type error in OPA's words (array.flatten: operand 1 must be
// array but got number); whether that stops the query or leaves the call undefined is the
// evaluator's business.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

function operand(name, xs) {
  if (!isArray(xs)) throw operandTypeError(name, 1, xs, 'array');
  return xs;
}

function reverse([xs]) {
  return arrayOf([...operand('array.reverse', xs)].reverse());
}

function flatten([xs]) {
  const out = [];
  for (const x of operand('array.flatten', xs)) {
    if (isArray(x)) out.push(...x);
    else out.push(x);
  }
  return arrayOf(out);
}

defineBuiltin('array.reverse', { fn: reverse });
defineBuiltin('array.flatten', { fn: flatten });
