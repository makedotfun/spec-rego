// L045-min-max: max, min over arrays and sets.
// OPA's max and min aggregates (topdown/aggregates.go): return the extreme element in OPA's
// total order (core/value.js compare()), or undefined when the collection is empty.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isSet } from '../core/value.js';

function extremum(name, raw, wantSign) {
  const col = operandOf(name, 1, raw, 'array', 'set');
  const items = isSet(col) ? col.values() : col;
  let best = undefined;
  for (const item of items) {
    if (best === undefined || compare(item, best) * wantSign > 0) best = item;
  }
  return best;
}

defineBuiltin('max', { fn: ([raw]) => extremum('max', raw, 1) });
defineBuiltin('min', { fn: ([raw]) => extremum('min', raw, -1) });
