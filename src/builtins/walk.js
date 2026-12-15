// L068-walk: `walk(value)` relation emitting `[path, subvalue]` pairs in pre-order DFS.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

function* walkRelation([root]) {
  const stack = [[[], root]];
  while (stack.length > 0) {
    const [path, val] = stack.pop();
    yield arrayOf([arrayOf([...path]), val]);
    if (isArray(val)) {
      for (let i = val.length - 1; i >= 0; i -= 1) {
        stack.push([[...path, num(BigInt(i))], val[i]]);
      }
    } else if (isObject(val)) {
      const entries = val.entries();
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        stack.push([[...path, entries[i][0]], entries[i][1]]);
      }
    } else if (isSet(val)) {
      const vals = val.values();
      for (let i = vals.length - 1; i >= 0; i -= 1) {
        stack.push([[...path, vals[i]], vals[i]]);
      }
    }
  }
}

defineBuiltin('walk', { relation: walkRelation });
