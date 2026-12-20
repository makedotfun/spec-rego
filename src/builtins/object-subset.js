// L053-object-subset: object.subset(super, sub), OPA v1.23.0's topdown/subset.go. Two objects: every key of sub is
// in super, recursing where both values are objects, both sets or both arrays, and equal otherwise. Two sets: every
// element of sub is in super, with no recursion into elements. Two arrays: sub appears in super as one contiguous
// run, again with no recursion. An array and a set: OPA counts down the set's size once per array element found in
// the set, duplicates in the array included, so [1, 1] holds {1, 2}. Anything else is OPA's operand error.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

function setSubset(superSet, subSet) {
  for (const elem of subSet) if (!superSet.has(elem)) return false;
  return true;
}

function arraySubset(superArray, subArray) {
  if (subArray.length > superArray.length) return false;
  if (equal(superArray, subArray)) return true;
  let superCursor = 0;
  let subCursor = 0;
  for (;;) {
    if (subCursor === subArray.length) return true;
    if (superCursor + subCursor === superArray.length) return false;
    if (equal(superArray[superCursor + subCursor], subArray[subCursor])) subCursor++;
    else {
      superCursor++;
      subCursor = 0;
    }
  }
}

function arraySetSubset(superArray, subSet) {
  let unmatched = subSet.size;
  for (const elem of superArray) {
    if (subSet.has(elem)) unmatched--;
    if (unmatched === 0) return true;
  }
  return false;
}

function objectSubset(superObj, subObj) {
  for (const [key, subValue] of subObj) {
    if (!superObj.has(key)) return false;
    const superValue = superObj.get(key);
    if (equal(superValue, subValue)) continue;
    if (isObject(superValue) && isObject(subValue)) {
      if (!objectSubset(superValue, subValue)) return false;
    } else if (isSet(superValue) && isSet(subValue)) {
      if (!setSubset(superValue, subValue)) return false;
    } else if (isArray(superValue) && isArray(subValue)) {
      if (!arraySubset(superValue, subValue)) return false;
    } else return false;
  }
  return true;
}

function subset([superValue, subValue], { name }) {
  if (isObject(superValue) && isObject(subValue)) return objectSubset(superValue, subValue);
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  if (isArray(superValue) && isSet(subValue)) return arraySetSubset(superValue, subValue);
  throw regoError(CODES.evalType, `${name}: both arguments ${name} must be of the same type or array and set`);
}

defineBuiltin('object.subset', { fn: subset });
