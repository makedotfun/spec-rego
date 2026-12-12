// L053-object-subset: object.subset(super, sub). Objects match recursively key by key, sets by exact
// elements, an array sub is a contiguous run of the super array (elements matching recursively), and a
// set sub of an array super needs every element present. Other combinations are not subsets.
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';
import { RegoObject, RegoSet, equal, keyOf } from '../core/value.js';

function objectSubset(superObj, sub) {
  if (!(sub instanceof RegoObject)) return false;
  return sub.entries().every(([k, v]) => superObj.has(k) && isSubset(superObj.get(k), v));
}

function arraySubset(superArr, sub) {
  if (sub instanceof RegoSet) {
    const present = new Set(superArr.map(keyOf));
    return sub.values().every((v) => present.has(keyOf(v)));
  }
  if (!Array.isArray(sub) || sub.length > superArr.length) return false;
  for (let start = 0; start + sub.length <= superArr.length; start++) {
    if (sub.every((v, i) => isSubset(superArr[start + i], v))) return true;
  }
  return false;
}

function isSubset(superValue, sub) {
  if (superValue instanceof RegoObject) return objectSubset(superValue, sub);
  if (superValue instanceof RegoSet) {
    return sub instanceof RegoSet && sub.values().every((v) => superValue.has(v));
  }
  if (Array.isArray(superValue)) return arraySubset(superValue, sub);
  return equal(superValue, sub);
}

defineBuiltin('object.subset', {
  fn: ([superValue, sub]) => {
    operandOf('object.subset', 1, superValue, 'object', 'array', 'set');
    operandOf('object.subset', 2, sub, 'object', 'array', 'set');
    return isSubset(superValue, sub);
  },
});
