// L046-sort: sort an array or a set into an array in OPA's value order.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';

defineBuiltin('sort', {
  fn: ([value]) => {
    operandOf('sort', 1, value, 'array', 'set');
    const items = isArray(value) ? [...value] : [...value.values()];
    return arrayOf(items.sort(compare));
  },
});
