// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// sum and product fold L038-arith's exact add/multiply over the numbers of an array (in order) or a set (in
// compare() order), starting from 0 resp. 1, so an empty collection answers 0 resp. 1. Operand errors are
// OPA's: `<name>: operand 1 must be one of {set, array} but got <type>` and, for a non-number element,
// `<name>: operand 1 must be array of numbers but got array containing <type>` (set likewise).

import { operandElementError, operandOf } from '../core/operands.js';
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber } from '../core/value.js';
import { add, multiply } from './arith.js';

function fold(name, [value], start, step) {
  operandOf(name, 1, value, 'set', 'array');
  const items = isArray(value) ? value : value.values();
  let out = num(start);
  for (const item of items) {
    if (!isNumber(item)) throw operandElementError(name, 1, value, item, 'number');
    out = step(out, item);
  }
  return out;
}

defineBuiltin('sum', { fn: (args) => fold('sum', args, 0, add) });
defineBuiltin('product', { fn: (args) => fold('product', args, 1, multiply) });
