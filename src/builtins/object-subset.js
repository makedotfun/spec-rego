// L053-object-subset: object.subset. Its row is in DESIGN.md "Leaves".
//
// object.subset(super, sub) answers whether sub is a subset of super, as OPA v1.23.0's builtinObjectSubset
// (topdown/subset.go) does. Two objects: every key of sub is in super and the values there are compared by
// objectSubset's recursion, which recurses only into object/object, set/set and array/array pairs; any other
// pair of values (a scalar, or an array against a set) must simply be equal, so {"a": [1, 2]} does not have
// {"a": {1}} as a subset. Two sets: every element of sub is an element of super, exactly, so a nested set is
// not matched partially ({1, {"a", "b"}} is not a subset of {1, {"a", "b", "c"}}). Two arrays: sub appears in
// super contiguously and in order, as a substring does ([1, 2, 3] has [2, 3] as a subset, not [1, 3] or
// [3, 2]); the empty array is a subset of every array. An array super with a set sub is OPA v1.23.0's counting
// check, repeats and all: it counts the elements of super (a repeated element counted each time it occurs)
// that are in sub, and answers whether that count reaches sub's size, with an empty super answering false
// even for the empty set; so object.subset(["a", "a"], {"a", "b"}) and object.subset(["a", "a"], {"a"}) are
// both true in v1.23.0. Every other pairing at the top level (a set super with an array sub, an object with
// an array, a scalar on either side) is an eval_type_error in ErrOperand's words, `object.subset: both
// arguments object.subset must be of the same type or array and set`, which strict mode raises and non-strict
// mode leaves undefined, never false.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

function setSubset(superValue, subValue) {
  return subValue.values().every((value) => superValue.has(value));
}

// sub as a contiguous run of super, in order; the empty sub is a run of every super.
function arraySubset(superValue, subValue) {
  for (let start = 0; start + subValue.length <= superValue.length; start += 1) {
    if (subValue.every((value, i) => equal(superValue[start + i], value))) return true;
  }
  return subValue.length === 0;
}

// The v1.23.0 count: super's elements that are in sub, repeats counted, reaching sub's size. An empty super
// never reaches it, not even for the empty sub.
function arraySetSubset(superValue, subValue) {
  if (superValue.length === 0) return false;
  return superValue.filter((element) => subValue.has(element)).length >= subValue.size;
}

// The values under a shared object key, short of an object/object pair (the worklist below takes
// those): set/set and array/array compare as at the top level, any other pair must simply be equal.
function valueSubset(superValue, subValue) {
  if (isSet(superValue) && isSet(subValue)) return setSubset(superValue, subValue);
  if (isArray(superValue) && isArray(subValue)) return arraySubset(superValue, subValue);
  return equal(superValue, subValue);
}

// Object/object pairs are walked with an explicit worklist, not recursion, so a value nested
// thousands of objects deep answers instead of overflowing the call stack.
function objectSubset(superValue, subValue) {
  const stack = [[superValue, subValue]];
  while (stack.length > 0) {
    const [sup, sub] = stack.pop();
    for (const [key, value] of sub.entries()) {
      if (!sup.has(key)) return false;
      const superVal = sup.get(key);
      if (isObject(superVal) && isObject(value)) stack.push([superVal, value]);
      else if (!valueSubset(superVal, value)) return false;
    }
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
