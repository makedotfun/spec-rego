// L068-walk: walk(x) relation yielding every [path, value] of a Rego value in pre-order.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

function* walkValue(node, path) {
  yield arrayOf([arrayOf(path), node]);
  if (isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      yield* walkValue(node[i], [...path, num(i)]);
    }
    return;
  }
  if (isObject(node)) {
    for (const [key, val] of node.entries()) {
      yield* walkValue(val, [...path, key]);
    }
    return;
  }
  if (isSet(node)) {
    for (const elem of node.values()) {
      yield* walkValue(elem, [...path, elem]);
    }
  }
}

defineBuiltin('walk', {
  relation: (args) => walkValue(args[0], []),
});
