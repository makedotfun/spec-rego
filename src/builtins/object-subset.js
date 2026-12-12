// L053-object-subset: object.subset. Its row is in DESIGN.md "Leaves".
//
// object.subset(super, sub) answers a boolean. Two objects: every key of sub is in super
// and the value under it is either equal or itself a subset, recursively -- a nested
// object, set or array pair is checked by its own rule below, anything else must be
// exactly equal. Two sets: every element of sub is a member of super, with no recursion
// into the elements. Two arrays: sub appears in super contiguously and in order, again
// with no recursion. An array super with a set sub: super contains every element of sub,
// in any order. Any other pairing (a set super with an array sub, an object against an
// array or a set, a scalar on either side) is OPA's eval_type_error, in its own words.
// The nested array/set pairing inside an object is not special: it is simply not a
// subset unless the two values are equal, which they cannot be across types.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

function setSubset(superSet, subSet) {
  for (const elem of subSet) {
    if (!superSet.has(elem)) return false;
  }
  return true;
}

function arraySubset(superArray, subArray) {
  if (subArray.length > superArray.length) return false;
  for (let start = 0; start + subArray.length <= superArray.length; start++) {
    let matched = true;
    for (let i = 0; i < subArray.length; i++) {
      if (!equal(superArray[start + i], subArray[i])) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return subArray.length === 0;
}

function arraySetSubset(superArray, subSet) {
  // OPA scans super and stops once every element of sub has been seen; with an empty
  // super the scan never runs, so even an empty sub set answers false there.
  let unmatched = subSet.size;
  for (const elem of superArray) {
    if (subSet.has(elem)) unmatched--;
    if (unmatched === 0) return true;
  }
  return false;
}

function nestedSubset(superValue, subValue) {
  if (equal(superValue, subValue)) return true;
  if (isObject(superValue) && isObject(subValue)) return objectSubset(superValue, subValue);
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  return false;
}

function objectSubset(superObject, subObject) {
  for (const [key, subValue] of subObject) {
    if (!superObject.has(key)) return false;
    if (!nestedSubset(superObject.get(key), subValue)) return false;
  }
  return true;
}

function subset([superValue, subValue]) {
  if (isObject(superValue) && isObject(subValue)) return objectSubset(superValue, subValue);
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  if (isArray(superValue) && isSet(subValue)) return arraySetSubset(superValue, subValue);
  throw regoError(CODES.evalType,
    'object.subset: both arguments object.subset must be of the same type or array and set');
}

defineBuiltin('object.subset', { fn: subset });
