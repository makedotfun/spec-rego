// L068-walk: walk: every [path, value] of a document, as a relation. Its row is in DESIGN.md "Leaves".
//
// OPA's walk yields the document itself at the empty path first, then every node under it depth-first: an
// array's elements by index, an object's members by key in the total order, a set's elements in the total
// order, the path growing by the index, the key, or the element itself. It is the one relation-form builtin
// of its wave: each [path, value] is a result the output term unifies with, so `walk(x, [path, v])` and
// `walk(x, [_, v])` both read off the same stream.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

/** The [key, child] pairs under `value`, in walk order; a scalar has none. */
function children(value) {
  if (isArray(value)) return value.map((child, i) => [num(i), child]);
  if (isObject(value)) return value.entries();
  if (isSet(value)) return value.values().map((child) => [child, child]);
  return [];
}

function* walk([root]) {
  const stack = [[arrayOf(), root]];
  while (stack.length !== 0) {
    const [path, value] = stack.pop();
    yield arrayOf([path, value]);
    const kids = children(value);
    for (let i = kids.length - 1; i >= 0; i--) {
      stack.push([arrayOf([...path, kids[i][0]]), kids[i][1]]);
    }
  }
}

defineBuiltin('walk', { relation: walk });
