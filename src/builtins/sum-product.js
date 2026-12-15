// L044-sum-product: sum, product over an array or a set of numbers. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregates fold the collection with the arithmetic leaf's own addition and multiplication, starting
// from the identity (0 for sum, 1 for product), so an empty collection gives the identity and every step
// keeps L038-arith's narrowest-representation rules: exact big integers, and a 64-bit-mantissa big.Float
// once a non-integer appears (in the order the elements are visited: array order, and a set in compare()
// order, as OPA iterates it). A non-collection operand, or a non-number element, is the operand type
// error in OPA's words; whether it stops the query or leaves the call undefined is the evaluator's
// business.

import { num } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isSet } from '../core/value.js';
import { add, multiply } from './arith.js';

function fold(name, xs, identity, step) {
  if (!isArray(xs) && !isSet(xs)) throw operandTypeError(name, 1, xs, 'array', 'set');
  let result = num(identity);
  for (const x of xs) {
    if (!isNumber(x)) throw operandElementError(name, 1, xs, x, 'number');
    result = step(result, x);
  }
  return result;
}

defineBuiltin('sum', { fn: ([xs]) => fold('sum', xs, 0, add) });
defineBuiltin('product', { fn: ([xs]) => fold('product', xs, 1, multiply) });
