// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregates fold the arithmetic leaf's addition and multiplication over the collection in its iteration
// order (an array's order, a set's sorted order), starting from 0 for sum and 1 for product, so an empty
// collection answers the starting value and every step keeps the arithmetic's exactness and result text.

import { num } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isSet } from '../core/value.js';
import { add, multiply } from './arith.js';

function aggregate(name, [collection]) {
  if (!isArray(collection) && !isSet(collection)) {
    throw operandTypeError(name, 1, collection, 'array', 'set');
  }
  const step = name === 'sum' ? add : multiply;
  let result = num(name === 'sum' ? 0n : 1n);
  for (const element of collection) {
    if (!isNumber(element)) throw operandElementError(name, 1, collection, element, 'number');
    result = step(result, element);
  }
  return result;
}

for (const name of ['sum', 'product']) {
  defineBuiltin(name, { fn: (args) => aggregate(name, args) });
}
