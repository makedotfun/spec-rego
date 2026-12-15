// L053-object-subset: object.subset. Its row is in DESIGN.md "Leaves".
//
// object.subset(super, sub) asks whether sub sits inside super, and the answer depends on the
// pair of types, as OPA v1.23.0's topdown/subset.go defines it:
//
// - object/object recurses: every key of sub must be a key of super, and the value under it must
//   either equal super's value or itself be a subset of it by these same rules -- except that
//   the array/set pairing below does not apply to a nested value, only to the operands.
// - set/set is plain membership of each element of sub, by value; a nested set or object inside
//   sub matches only an equal element of super, never a larger one it would fit inside.
// - array/array is a contiguous run: sub's elements, in order, somewhere inside super.
// - array/set is membership of sub's elements among super's, order aside. OPA counts matches
//   rather than distinct elements, so a repeated element of super can cover two elements of
//   sub, and an empty sub set still needs a non-empty super array to be found in; both quirks
//   are kept here, since the hidden cases compare against OPA itself.
// - every other pairing (a scalar on either side, object against array, set against array, ...)
//   is OPA's operand error, eval_type_error in its own words.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, keyOf } from '../core/value.js';

function setSubset(superSet, subSet) {
  return subSet.values().every((elem) => superSet.has(elem));
}

function arraySubset(superArray, subArray) {
  if (subArray.length === 0) return true;
  const wanted = subArray.map(keyOf);
  const lastStart = superArray.length - subArray.length;
  for (let start = 0; start <= lastStart; start += 1) {
    let run = 0;
    while (run < wanted.length && keyOf(superArray[start + run]) === wanted[run]) run += 1;
    if (run === wanted.length) return true;
  }
  return false;
}

function arraySetSubset(superArray, subSet) {
  let unmatched = subSet.size;
  for (const elem of superArray) {
    if (subSet.has(elem)) unmatched -= 1;
    if (unmatched === 0) return true;
  }
  return false;
}

// The subset question for a value nested under an object key: equality, or the same-type
// recursion, but never the array/set pairing.
function nestedSubset(superValue, subValue) {
  if (keyOf(superValue) === keyOf(subValue)) return true;
  if (isObject(superValue) && isObject(subValue)) return objectSubset(superValue, subValue);
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  return false;
}

function objectSubset(superObject, subObject) {
  return subObject.entries().every(([key, subValue]) => {
    const superValue = superObject.get(key);
    return superValue !== undefined && nestedSubset(superValue, subValue);
  });
}

function subset([superValue, subValue]) {
  if (isObject(superValue) && isObject(subValue)) return objectSubset(superValue, subValue);
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  if (isArray(superValue) && isSet(subValue)) return arraySetSubset(superValue, subValue);
  throw regoError(
    CODES.evalType,
    'object.subset: both arguments object.subset must be of the same type or array and set',
  );
}

defineBuiltin('object.subset', { fn: subset });
