// L045 w2: max and min builtins.
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray } from '../core/value.js';
import { operandOf } from '../core/operands.js';

// max/min take an array or a set (catalogue: any<array, set>) and return
// the greatest / least element under the total order of values, so mixed
// types compare by type first, then within the type. An empty collection
// is undefined in OPA, not a builtin error: the fn returns undefined,
// which leaves the call undefined. On a tie the first element encountered
// stands, so max([1.0, 1]) keeps the 1.0 spelling.
function extreme(name, collection, wantMax) {
  operandOf(name, 1, collection, 'array', 'set');
  const items = isArray(collection) ? collection : collection.values();
  if (items.length === 0) {
    return undefined;
  }
  let best = items[0];
  for (let i = 1; i < items.length; i += 1) {
    const order = compare(items[i], best);
    if (wantMax ? order > 0 : order < 0) {
      best = items[i];
    }
  }
  return best;
}

defineBuiltin('max', {
  fn: ([collection]) => extreme('max', collection, true),
});

defineBuiltin('min', {
  fn: ([collection]) => extreme('min', collection, false),
});
