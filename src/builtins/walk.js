// L068-walk (wave 3): the walk builtin, as a relation.
//
// walk(x) yields one [path, value] pair for x itself and for every value
// nested inside it, in pre-order: a value comes before the values it
// contains. The path is the array of steps from x down to the value, so
// the pair for x itself is [[], x]. A step is:
//   - into an array: the element's index, as a number;
//   - into an object: the entry's key, whatever value that is;
//   - into a set: the element itself (a set element is its own key).
// Children are visited in the order the value itself iterates: array
// index order, and compare() order for object keys and set elements
// (RegoObject.entries() and RegoSet.values() already give that order).
// Scalars have no children, so walk of a scalar yields just [[], x].
//
// The traversal is iterative with an explicit stack, so nesting depth is
// bounded by memory rather than the call stack, and it is lazy: pairs
// are produced one at a time as the relation is consumed, so a consumer
// that stops early (a match that already failed, a first result) does
// not pay for the rest of the document. Each pair's path is a fresh
// frozen array; no path is shared with or mutated by a later pair.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

// The [step, child] pairs of a composite value, in iteration order, or
// an empty array for a scalar.
function childrenOf(value) {
  if (isArray(value)) {
    return value.map((child, index) => [num(index), child]);
  }
  if (isObject(value)) {
    return value.entries();
  }
  if (isSet(value)) {
    return value.values().map((child) => [child, child]);
  }
  return [];
}

function* walkRelation([root]) {
  // Stack frames are [path, value]; children are pushed in reverse so
  // they pop in iteration order, keeping the walk pre-order.
  const stack = [[arrayOf(), root]];
  while (stack.length > 0) {
    const [path, value] = stack.pop();
    yield arrayOf([path, value]);
    const children = childrenOf(value);
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const [step, child] = children[i];
      stack.push([arrayOf([...path, step]), child]);
    }
  }
}

defineBuiltin('walk', { relation: walkRelation });
