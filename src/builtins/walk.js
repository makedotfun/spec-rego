// L068-walk: walk: every [path, value] of a document, as a relation. Its row is in DESIGN.md
// "Leaves". Pre-order: the document itself at [], then each child — array elements by index,
// object entries in compare() order of keys, set elements in compare() order with the element
// itself as the path segment. Iterative, so deep documents do not overflow the stack.

import { defineBuiltin } from '../core/registry.js';
import { num } from '../core/number.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

function* walk([root]) {
  const stack = [{ path: [], value: root, kids: null, i: 0 }];
  while (stack.length > 0) {
    const f = stack[stack.length - 1];
    if (f.kids === null) {
      yield arrayOf([arrayOf(f.path), f.value]);
      if (isArray(f.value)) f.kids = f.value.map((v, i) => [num(i), v]);
      else if (isObject(f.value)) f.kids = [...f.value.entries()];
      else if (isSet(f.value)) f.kids = [...f.value.values()].map((v) => [v, v]);
      else f.kids = [];
    }
    if (f.i < f.kids.length) {
      const [segment, value] = f.kids[f.i++];
      stack.push({ path: [...f.path, segment], value, kids: null, i: 0 });
    } else stack.pop();
  }
}

defineBuiltin('walk', { relation: walk });
