// L046-sort: sort.
// OPA's sort (topdown/aggregates.go): returns an array of the elements of an array or set in
// OPA's total order (core/value.js compare()).

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isSet } from '../core/value.js';

function builtinSort([raw]) {
  const val = operandOf('sort', 1, raw, 'array', 'set');
  if (isSet(val)) return arrayOf(val.values());
  return arrayOf([...val].sort(compare));
}

defineBuiltin('sort', { fn: builtinSort });
