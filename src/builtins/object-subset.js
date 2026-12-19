// L053-object-subset: object.subset.
// OPA's object.subset (topdown/object.go): checks whether sub is a subset of super across
// objects (recursive), sets (membership), arrays (contiguous subarray), and array-super/set-sub.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet, setOf, typeName } from '../core/value.js';

function arrayContainsSubarray(sup, sub) {
  if (sub.length === 0) return true;
  if (sub.length > sup.length) return false;
  for (let i = 0; i <= sup.length - sub.length; i++) {
    let ok = true;
    for (let j = 0; j < sub.length; j++) {
      if (!isSubsetValue(sup[i + j], sub[j])) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function isSubsetValue(sup, sub) {
  if (isObject(sup) && isObject(sub)) {
    for (const [k, v] of sub.entries()) {
      if (!sup.has(k) || !isSubsetValue(sup.get(k), v)) return false;
    }
    return true;
  }
  if (isSet(sup) && isSet(sub)) {
    for (const elem of sub.values()) {
      if (!sup.has(elem)) return false;
    }
    return true;
  }
  if (isArray(sup) && isArray(sub)) return arrayContainsSubarray(sup, sub);
  if (isArray(sup) && isSet(sub)) {
    const supSet = setOf(sup);
    for (const elem of sub.values()) {
      if (!supSet.has(elem)) return false;
    }
    return true;
  }
  return equal(sup, sub);
}

function builtinObjectSubset([rawSup, rawSub]) {
  const sup = operandOf('object.subset', 1, rawSup, 'object', 'array', 'set');
  const sub = operandOf('object.subset', 2, rawSub, 'object', 'array', 'set');
  const compatible =
    (isObject(sup) && isObject(sub)) ||
    (isSet(sup) && isSet(sub)) ||
    (isArray(sup) && (isArray(sub) || isSet(sub)));
  if (!compatible) {
    throw operandError('object.subset', 2, `must match operand 1 type (${typeName(sup)}) but got ${typeName(sub)}`);
  }
  return isSubsetValue(sup, sub);
}

defineBuiltin('object.subset', { fn: builtinObjectSubset });
// throws this leaf's not-implemented RegoError; the leaf's pull request replaces it whole.

import { notImplemented } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';

const LEAF = 'L053-object-subset';
const stub = () => notImplemented(LEAF);

defineBuiltin('object.subset', { fn: stub });
