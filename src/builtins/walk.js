// L068-walk: walk: every [path, value] of a document, as a relation.
// OPA's walk builtin (topdown/walk.go): depth-first pre-order traversal yielding [path, value]
// for the root and every nested element of arrays, objects, and sets.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet } from '../core/value.js';

function* walkValue(val, path) {
  yield arrayOf([arrayOf(path), val]);
  if (isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      yield* walkValue(val[i], [...path, num(i)]);
    }
  } else if (isObject(val)) {
    for (const [k, v] of val.entries()) {
      yield* walkValue(v, [...path, k]);
    }
  } else if (isSet(val)) {
    for (const elem of val.values()) {
      yield* walkValue(elem, [...path, elem]);
    }
  }
}

defineBuiltin('walk', { relation: ([val]) => walkValue(val, []) });
