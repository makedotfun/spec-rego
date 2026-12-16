// L044-sum-product: sum, product.
import { num } from '../core/number.js';
import { add, multiply } from './arith.js';
import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandElementError } from '../core/operands.js';
import { isNumber, isSet } from '../core/value.js';

const LEAF = 'L044-sum-product';

function sum([xs]) {
  operandOf('sum', 1, xs, 'array', 'set');
  const items = isSet(xs) ? xs.values() : xs;
  let res = num(0);
  for (const x of items) {
    if (!isNumber(x)) throw operandElementError('sum', 1, xs, x, 'number');
    res = add(res, x);
  }
  return res;
}

function product([xs]) {
  operandOf('product', 1, xs, 'array', 'set');
  const items = isSet(xs) ? xs.values() : xs;
  let res = num(1);
  for (const x of items) {
    if (!isNumber(x)) throw operandElementError('product', 1, xs, x, 'number');
    res = multiply(res, x);
  }
  return res;
}

defineBuiltin('sum', { fn: sum });
defineBuiltin('product', { fn: product });
