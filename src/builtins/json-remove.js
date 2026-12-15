// L063-json-remove: json.remove (G03-json-paths).
// Matches OPA v1.23.0 (v1/topdown/json.go: builtinJSONRemove, jsonRemove).

import { defineBuiltin } from '../core/registry.js';
import {
  arrayOf,
  isArray,
  isObject,
  isScalar,
  isSet,
  objectOf,
  setOf,
} from '../core/value.js';
import { getJSONPaths, pathsToObject, requireObjectOperand } from './json-filter/paths.js';

const NAME = 'json.remove';

function removeFromObject(obj, removeObj) {
  const pairs = [];
  for (const [k, v] of obj.entries()) {
    const next = removeValue(v, removeObj.get(k));
    if (next !== undefined) pairs.push([k, next]);
  }
  return objectOf(pairs);
}

function removeFromSet(set, removeObj) {
  const out = [];
  for (const item of set.values()) {
    const next = removeValue(item, removeObj.get(item));
    if (next !== undefined) out.push(next);
  }
  return setOf(out);
}

function removeFromArray(arr, removeObj) {
  const out = [];
  for (let i = 0; i < arr.length; i += 1) {
    const next = removeValue(arr[i], removeObj.get(String(i)));
    if (next !== undefined) out.push(next);
  }
  return arrayOf(out);
}

function removeValue(value, removeTree) {
  if (removeTree === undefined) return value;
  if (removeTree === null) return undefined;
  if (!isObject(removeTree)) return value;
  if (isScalar(value)) return value;
  if (isObject(value)) return removeFromObject(value, removeTree);
  if (isSet(value)) return removeFromSet(value, removeTree);
  if (isArray(value)) return removeFromArray(value, removeTree);
  return value;
}

function builtinJsonRemove([target, paths]) {
  const obj = requireObjectOperand(NAME, target);
  const parsed = getJSONPaths(NAME, paths);
  const removeTree = pathsToObject(parsed);
  return removeValue(obj, removeTree);
}

defineBuiltin(NAME, { fn: builtinJsonRemove });
