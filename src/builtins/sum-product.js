// L044-sum-product: sum, product.
// OPA's sum and product aggregates (topdown/aggregates.go): sum adds numbers in an array or set
// (0 when empty); product multiplies numbers in an array or set (1 when empty).

import { add, multiply } from './arith.js';
import { num } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, typeName } from '../core/value.js';

function elementsOf(name, raw) {
  const col = operandOf(name, 1, raw, 'array', 'set');
  return isSet(col) ? col.values() : col;
}

function reduceNumeric(name, raw, identity, op) {
  let acc = num(identity);
  for (const item of elementsOf(name, raw)) {
    if (!isNumber(item)) {
      throw operandError(name, 1, `must be array or set of numbers but got ${typeName(item)}`);
    }
    acc = op(acc, item);
  }
  return acc;
}

defineBuiltin('sum', { fn: ([raw]) => reduceNumeric('sum', raw, 0, add) });
defineBuiltin('product', { fn: ([raw]) => reduceNumeric('product', raw, 1, multiply) });
