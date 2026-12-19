// L053 w2: object.subset.
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';
import { operandOf } from '../core/operands.js';

// Whether `sub` appears contiguously, in order, inside `sup`, comparing
// elements by exact equality (no recursion into them). An empty `sub`
// appears in every array, including an empty one.
function contiguousIn(sup, sub) {
  for (let start = 0; start + sub.length <= sup.length; start += 1) {
    let matches = true;
    for (let offset = 0; offset < sub.length; offset += 1) {
      if (!equal(sup[start + offset], sub[offset])) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return true;
    }
  }
  return false;
}

// Whether every element of the set `sub` is an element of the array
// `sup`, in any order and by exact equality. Each element of `sub` is
// checked on its own, so a repeated element of `sup` cannot stand in
// for a different element that is missing; an empty `sub` is contained
// in every array, including an empty one.
function arrayContainsSet(sup, sub) {
  for (const item of sub.values()) {
    if (!sup.some((candidate) => equal(candidate, item))) {
      return false;
    }
  }
  return true;
}

// OPA subset, following its documented cases:
//   object/object: every key of sub is in super and the values are
//     themselves in the subset relation, recursively;
//   set/set: every element of sub is a member of super, exactly;
//   array/array: sub appears contiguously in order in super, exactly;
//   array/set: super contains every element of sub, exactly.
// Any other pairing (set/array, object/array, a composite against a
// scalar, and so on) is not a subset, and two scalars are in the
// relation only when equal. The object recursion runs on an explicit
// stack so deeply nested objects do not exhaust the call stack.
function isSubset(sup, sub) {
  const pending = [[sup, sub]];
  while (pending.length > 0) {
    const [superValue, subValue] = pending.pop();
    if (isObject(superValue) && isObject(subValue)) {
      for (const [key, value] of subValue.entries()) {
        if (!superValue.has(key)) {
          return false;
        }
        pending.push([superValue.get(key), value]);
      }
    } else if (isArray(superValue) && isArray(subValue)) {
      if (!contiguousIn(superValue, subValue)) {
        return false;
      }
    } else if (isArray(superValue) && isSet(subValue)) {
      if (!arrayContainsSet(superValue, subValue)) {
        return false;
      }
    } else if (isSet(superValue) && isSet(subValue)) {
      for (const item of subValue.values()) {
        if (!superValue.has(item)) {
          return false;
        }
      }
    } else if (!equal(superValue, subValue)) {
      return false;
    }
  }
  return true;
}

defineBuiltin('object.subset', {
  fn: ([sup, sub]) => {
    operandOf('object.subset', 1, sup, 'array', 'object', 'set');
    operandOf('object.subset', 2, sub, 'array', 'object', 'set');
    return isSubset(sup, sub);
  },
});
