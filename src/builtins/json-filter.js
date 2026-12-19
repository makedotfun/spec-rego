// L062-json-filter: json.filter (G03-json-paths).

import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isScalar, isSet, objectOf, setOf } from '../core/value.js';
import { parseJsonPaths } from './json-filter/paths.js';

function filterArray(arr, filter) {
  const out = [];
  for (let i = 0; i < arr.length; i += 1) {
    const sub = filter.get(String(i));
    if (sub !== undefined) out.push(filterValue(arr[i], sub));
  }
  return arrayOf(out);
}

function filterSet(set, filter) {
  const out = [];
  for (const elem of set.values()) {
    const sub = filter.get(elem);
    if (sub !== undefined) out.push(filterValue(elem, sub));
  }
  return setOf(out);
}

function filterObject(obj, filter) {
  const iterObj = obj.size < filter.size ? filter : obj;
  const other = iterObj === obj ? filter : obj;
  const pairs = [];
  for (const [key] of iterObj.entries()) {
    if (other.has(key)) {
      pairs.push([key, filterValue(obj.get(key), filter.get(key))]);
    }
  }
  return objectOf(pairs);
}

function filterValue(value, filter) {
  if (filter === null || isScalar(value)) return value;
  if (isArray(value)) return filterArray(value, filter);
  if (isSet(value)) return filterSet(value, filter);
  if (isObject(value)) return filterObject(value, filter);
  return value;
}

defineBuiltin('json.filter', {
  fn: (args, bctx) => {
    const { obj, tree } = parseJsonPaths(bctx.name, args);
    return filterValue(obj, tree);
  },
});
