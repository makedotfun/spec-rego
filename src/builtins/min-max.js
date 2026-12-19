// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregates (topdown/builtins.go: builtinMax, builtinMin) walk the collection
// once and keep the extreme element under ast.Compare, the total order of values
// (null < boolean < number < string < array < object < set), so a mixed collection
// has a definite answer. An equal element never replaces the one already kept, so
// among equals the first spelling stands. An empty array or set is undefined, not
// an error. Any other operand is refused in OPA's operand words.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray, isSet } from '../core/value.js';

function extreme(name, [collection]) {
  if (!isArray(collection) && !isSet(collection)) {
    throw operandTypeError(name, 1, collection, 'array', 'set');
  }
  const items = isArray(collection) ? collection : collection.values();
  let best;
  for (const item of items) {
    if (best === undefined) best = item;
    else {
      const order = compare(item, best);
      if (name === 'max' ? order > 0 : order < 0) best = item;
    }
  }
  return best;
}

defineBuiltin('max', { fn: (args) => extreme('max', args) });
defineBuiltin('min', { fn: (args) => extreme('min', args) });
