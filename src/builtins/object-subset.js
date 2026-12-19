// L053-object-subset: object.subset. Its row is in DESIGN.md "Leaves".
//
// object.subset(super, sub) answers whether `sub` is contained in `super`, as OPA's builtinObjectSubset does:
// two objects when every key of sub is in super and its value is contained in super's value the same way; two
// arrays, two sets, or an array super with a set sub when every element of sub is an element of super (by
// value); anything else contained only when the two values are equal. Operands that are not both objects,
// both arrays, both sets or an array and a set are the eval_type_error `object.subset: both arguments
// object.subset must be of the same type or array and set`.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet, setOf } from '../core/value.js';

function contained(superValue, subValue) {
  if (isObject(superValue) && isObject(subValue)) {
    return subValue.entries().every(([k, v]) => {
      const mine = superValue.get(k);
      return mine !== undefined && contained(mine, v);
    });
  }
  const superItems = isArray(superValue) ? superValue : isSet(superValue) ? superValue.values() : null;
  const subItems = isArray(subValue) ? subValue : isSet(subValue) ? subValue.values() : null;
  if (superItems !== null && subItems !== null) {
    const present = setOf(superItems);
    return subItems.every((v) => present.has(v));
  }
  return equal(superValue, subValue);
}

function subset([superValue, subValue]) {
  const ok = (isObject(superValue) && isObject(subValue))
    || (isArray(superValue) && (isArray(subValue) || isSet(subValue)))
    || (isSet(superValue) && isSet(subValue));
  if (!ok) {
    throw regoError(CODES.evalType,
      'object.subset: both arguments object.subset must be of the same type or array and set');
  }
  return contained(superValue, subValue);
}


defineBuiltin('object.subset', { fn: subset });
