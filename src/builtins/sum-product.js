// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's sum and product (topdown/builtins.go: builtinSum, builtinProduct) fold an array or a set of numbers
// with the arithmetic of L038-arith, starting from 0 and 1, so an empty collection answers the identity and the
// result's text is the text that arithmetic gives. A set folds in compare() order, as OPA iterates it. An
// element that is not a number is the eval_type_error naming the collection and the element's type; any other
// operand is the eval_type_error naming the two kinds it takes.

import { add, multiply } from './arith.js';
import { num } from '../core/number.js';
import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber } from '../core/value.js';

function fold(name, [value]) {
  operandOf(name, 1, value, 'array', 'set');
  const items = isArray(value) ? value : value.values();
  let result = num(name === 'sum' ? '0' : '1');
  for (const item of items) {
    if (!isNumber(item)) throw operandElementError(name, 1, value, item, 'number');
    result = name === 'sum' ? add(result, item) : multiply(result, item);
  }
  return result;
}

defineBuiltin('sum', { fn: (args) => fold('sum', args) });
defineBuiltin('product', { fn: (args) => fold('product', args) });
