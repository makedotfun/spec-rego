// L045-min-max: max and min over an array or a set, in OPA's value order. An
// empty collection is undefined, so these are relations yielding zero or one
// result; of equal extremes the first in iteration order stands.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray } from '../core/value.js';

function extreme(name, value, want) {
  operandOf(name, 1, value, 'array', 'set');
  const items = isArray(value) ? value : value.values();
  let best;
  for (const item of items) {
    if (best === undefined || compare(item, best) === want) best = item;
  }
  return best === undefined ? [] : [best];
}

defineBuiltin('max', { relation: ([v]) => extreme('max', v, 1) });
defineBuiltin('min', { relation: ([v]) => extreme('min', v, -1) });
