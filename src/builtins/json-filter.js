// L062-json-filter: json.filter (G03-json-paths).
// Matches OPA v1.23.0 (v1/topdown/json.go: builtinJSONFilter, v1/ast/term.go: Object.Filter / filterObject).

import { defineBuiltin } from '../core/registry.js';
import {
  arrayOf,
  isArray,
  isScalar,
  isSet,
  objectOf,
  setOf,
} from '../core/value.js';
import { getJSONPaths, pathsToObject, requireObjectOperand } from './json-filter/paths.js';

const NAME = 'json.filter';

function filterArray(arr, filterObj) {
  const out = [];
  for (let i = 0; i < arr.length; i += 1) {
    const subFilter = filterObj.get(String(i));
    if (subFilter !== undefined) {
      out.push(filterValue(arr[i], subFilter));
    }
  }
  return arrayOf(out);
}

function filterSet(set, filterObj) {
  const out = [];
  for (const item of set.values()) {
    const subFilter = filterObj.get(item);
    if (subFilter !== undefined) {
      out.push(filterValue(item, subFilter));
    }
  }
  return setOf(out);
}

function filterRegoObject(obj, filterObj) {
  const pairs = [];
  const iterateFirst = obj.size < filterObj.size ? filterObj : obj;
  const other = iterateFirst === filterObj ? obj : filterObj;
  for (const [k] of iterateFirst.entries()) {
    if (other.has(k)) {
      pairs.push([k, filterValue(obj.get(k), filterObj.get(k))]);
    }
  }
  return objectOf(pairs);
}

function filterValue(value, filter) {
  if (filter === null) return value;
  if (isScalar(value)) return value;
  if (isArray(value)) return filterArray(value, filter);
  if (isSet(value)) return filterSet(value, filter);
  return filterRegoObject(value, filter);
}

function builtinJsonFilter([target, paths]) {
  const obj = requireObjectOperand(NAME, target);
  const parsed = getJSONPaths(NAME, paths);
  const filterTree = pathsToObject(parsed);
  return filterValue(obj, filterTree);
}

defineBuiltin(NAME, { fn: builtinJsonFilter });
