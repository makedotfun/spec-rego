// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregates (topdown/aggregate.go) fold an array's elements in order, and a set's in compare() order
// (DESIGN.md "Values"), starting from the identity: sum of no numbers is 0 and product of none is 1. Each
// step is L038-arith's binary operation, with its narrowest exact representation: integers stay exact however
// many digits they have (`sum([49649733057, 1])` is 49649733058, never a rounded double), and once a fraction
// enters, the fold continues at big.Float's 64 bits' precision and the result is written as FloatToNumber
// writes it, so `sum([1.50])` is 1.5 and `product([2, 0.5])` is 1.
//
// The operand must be an array or a set of numbers. Anything else is refused with eval_type_error in OPA's
// words: a non-collection as `sum: operand 1 must be one of {array, set} but got string`, and a non-number
// element as `sum: operand 1 must be array of numbers but got array containing string` (likewise for a set,
// and for product). Whether an error stops the query or only leaves the call undefined is the evaluator's
// business (DESIGN.md "Builtin errors").

import { num } from '../core/number.js';
import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber } from '../core/value.js';
import { add, multiply } from './arith.js';

function fold(name, [collection], identity, op) {
  operandOf(name, 1, collection, 'array', 'set');
  let acc = num(identity);
  for (const element of isArray(collection) ? collection : collection.values()) {
    if (!isNumber(element)) throw operandElementError(name, 1, collection, element, 'number');
    acc = op(acc, element);
  }
  return acc;
}

defineBuiltin('sum', { fn: (args) => fold('sum', args, 0n, add) });
defineBuiltin('product', { fn: (args) => fold('product', args, 1n, multiply) });
