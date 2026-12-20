// L053-object-subset: object.subset(super, sub), as OPA v1.23.0's builtinObjectSubset (v1/topdown/subset.go).
// Two objects: every key of sub is in super, and the values under a shared key are equal or themselves in the
// subset relation -- recursively for two objects, by membership for two sets, by contiguous appearance for two
// arrays; a nested array against a nested set (or any other unlike pair) is simply unequal, hence not a subset.
// Two sets: every element of sub is in super, with no recursion into the elements. Two arrays: sub appears in
// super contiguously and in order, again with no recursion. An array super against a set sub: OPA counts the
// elements of super that are in sub, repeats included, and answers true once that count reaches sub's size, so a
// repeated element can stand in for a missing one, an empty sub is a subset of any non-empty array, and
// object.subset([], set()) is false. Any other pairing of operand types is OPA's operand error.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

function setSubset(superSet, subSet) {
  for (const elem of subSet) if (!superSet.has(elem)) return false;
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
  return false;
}

function arraySetSubset(superArray, subSet) {
  let unmatched = subSet.size;
  for (const elem of superArray) {
    if (subSet.has(elem)) unmatched--;
    if (unmatched === 0) return true;
  }
  return false;
}

// Whether the values under one shared key stand in the subset relation, pushing a nested object pair onto the
// stack to be checked in its turn rather than recursing.
function valueSubset(superValue, subValue, stack) {
  if (equal(superValue, subValue)) return true;
  if (isObject(superValue) && isObject(subValue)) {
    stack.push([superValue, subValue]);
    return true;
  }
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  return false;
}

function objectSubset(superObject, subObject) {
  const stack = [[superObject, subObject]];
  while (stack.length > 0) {
    const [superObj, subObj] = stack.pop();
    for (const [key, subValue] of subObj.entries()) {
      if (!superObj.has(key)) return false;
      if (!valueSubset(superObj.get(key), subValue, stack)) return false;
    }
  }
  return true;
}

function subset([superValue, subValue], { name }) {
  if (isObject(superValue) && isObject(subValue)) return objectSubset(superValue, subValue);
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  if (isArray(superValue) && isSet(subValue)) return arraySetSubset(superValue, subValue);
  throw regoError(CODES.evalType, `${name}: both arguments object.subset must be of the same type or array and set`);
}

defineBuiltin('object.subset', { fn: subset });
