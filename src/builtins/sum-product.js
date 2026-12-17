// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregates (topdown/aggregates.go: builtinSum, builtinProduct) fold an array's elements in
// order, or a set's elements in its iteration (compare) order, over the identity -- 0 for sum, 1
// for product, so an empty array or set gives that identity -- with the same number addition and
// multiplication as `plus` and `mul` (L038-arith's add and multiply: exact for integers of any
// size, a 64-bit big.Float otherwise). Anything but an array or a set is an operand type error,
// and a non-number element is an operand element error naming the first such element met.

import { num } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isSet } from '../core/value.js';
import { add, multiply } from './arith.js';

function aggregate(name, identity, op, [collection]) {
  if (!isArray(collection) && !isSet(collection)) {
    throw operandTypeError(name, 1, collection, 'array', 'set');
  }
  const elements = isArray(collection) ? collection : collection.values();
  let result = num(identity);
  for (const element of elements) {
    if (!isNumber(element)) throw operandElementError(name, 1, collection, element, 'number');
    result = op(result, element);
  }
  return result;
}

defineBuiltin('sum', { fn: (args) => aggregate('sum', '0', add, args) });
defineBuiltin('product', { fn: (args) => aggregate('product', '1', multiply, args) });
