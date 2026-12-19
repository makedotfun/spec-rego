// L046 w2: sort builtin.
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';
import { operandOf } from '../core/operands.js';

// sort takes an array or a set (catalogue: any<array, set>; an object is
// an operand type error, not sorted by its keys) and returns an array of
// the elements in the total order of values: by type first (null,
// boolean, number, string, array, object, set), then within the type.
// Duplicates in an array are kept.
defineBuiltin('sort', {
  fn: ([collection]) => {
    operandOf('sort', 1, collection, 'array', 'set');
    const items = isArray(collection) ? [...collection] : [...collection.values()];
    items.sort(compare);
    return arrayOf(items);
  },
});
