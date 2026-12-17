// L053-object-subset: object.subset. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/subset.go (builtinObjectSubset, objectSubset, setSubset, arraySubset, arraySetSubset); Open
// Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). Both operands must be objects, both
// sets, both arrays, or an array and a set; anything else is the builtin's eval_type_error. Objects recurse by key
// (nested objects, sets and arrays are compared as subsets too); sets compare by member; arrays test whether the
// sub array appears as a contiguous run of equal elements; and an array super against a set sub tests whether the
// set's members all appear in the array (an empty set sub passes only a non-empty array, as OPA's Until reports).
// Values that are not objects, sets or arrays compare by equality.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

const WRONG_TYPES = 'both arguments object.subset must be of the same type or array and set';

/** Whether `sub` is an object subset of `super` (objectSubset). */
function objectSubset(superValue, subValue) {
  for (const [key, subMember] of subValue.entries()) {
    if (!superValue.has(key)) return false;
    const superMember = superValue.get(key);
    if (equal(subMember, superMember)) continue;
    if (isObject(superMember) && isObject(subMember)) {
      if (!objectSubset(superMember, subMember)) return false;
    } else if (isSet(superMember) && isSet(subMember)) {
      if (!setSubset(superMember, subMember)) return false;
    } else if (isArray(superMember) && isArray(subMember)) {
      if (!arraySubset(superMember, subMember)) return false;
    } else return false;
  }
  return true;
}

/** Whether every member of `sub` is in `super` (setSubset). */
function setSubset(superValue, subValue) {
  for (const member of subValue.values()) if (!superValue.has(member)) return false;
  return true;
}

/** Whether `sub` appears as one run of adjacent elements of `super` (arraySubset). */
function arraySubset(superValue, subValue) {
  if (subValue.length > superValue.length) return false;
  if (equal(subValue, superValue)) return true;
  let superAt = 0;
  let subAt = 0;
  for (;;) {
    if (subAt === subValue.length) return true;
    if (superAt + subAt === superValue.length) return false;
    if (equal(superValue[superAt + subAt], subValue[subAt])) subAt += 1;
    else {
      superAt += 1;
      subAt = 0;
    }
  }
}

/** Whether every member of the set `sub` is an element of the array `super` (arraySetSubset). */
function arraySetSubset(superValue, subValue) {
  let unmatched = subValue.size;
  for (const element of superValue) {
    if (subValue.has(element)) unmatched -= 1;
    if (unmatched === 0) return true;
  }
  return false;
}

function objectSubsetCall([superValue, subValue]) {
  if (isObject(superValue) && isObject(subValue)) return objectSubset(superValue, subValue);
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  if (isArray(superValue) && isSet(subValue)) return arraySetSubset(superValue, subValue);
  throw regoError(CODES.evalType, `object.subset: ${WRONG_TYPES}`);
}

defineBuiltin('object.subset', { fn: objectSubsetCall });
