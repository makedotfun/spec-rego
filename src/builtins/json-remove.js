// L063-json-remove: json.remove (G03-json-paths).

import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isScalar, isSet, objectOf, setOf } from '../core/value.js';
import { parseJsonPaths } from './json-filter/paths.js';

function removeArray(arr, mask) {
  const kept = [];
  for (let i = 0; i < arr.length; i += 1) {
    const res = removeValue(arr[i], mask.get(String(i)));
    if (res !== undefined) kept.push(res);
  }
  return arrayOf(kept);
}

function removeSet(set, mask) {
  const kept = [];
  for (const elem of set.values()) {
    const res = removeValue(elem, mask.get(elem));
    if (res !== undefined) kept.push(res);
  }
  return setOf(kept);
}

function removeObject(obj, mask) {
  const pairs = [];
  for (const [key, val] of obj.entries()) {
    const res = removeValue(val, mask.get(key));
    if (res !== undefined) pairs.push([key, res]);
  }
  return objectOf(pairs);
}

function removeValue(value, mask) {
  if (mask === undefined) return value;
  if (mask === null) return undefined;
  if (!isObject(mask) || isScalar(value)) return value;
  if (isArray(value)) return removeArray(value, mask);
  if (isSet(value)) return removeSet(value, mask);
  if (isObject(value)) return removeObject(value, mask);
  return value;
}

defineBuiltin('json.remove', {
  fn: (args, bctx) => {
    const { obj, tree } = parseJsonPaths(bctx.name, args);
    return removeValue(obj, tree);
  },
});
