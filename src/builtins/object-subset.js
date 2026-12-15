// L053-object-subset: object.subset(super, sub). Semantics are OPA v1.23.0's: the result is `true`
// when sub is a subset of super and undefined otherwise (never `false`). Objects recurse key by key:
// every key of sub must be in super and the values under it must themselves stand in the subset
// relation, scalars by exact value equality (1, 1.0 and 1e0 are one number). Sets check membership
// of sub's elements in super without recursing into them, arrays check that sub appears contiguously
// and in order within super (elements equal, no recursion), and an array super with a set sub checks
// membership without regard to order. Any other pairing at the top level -- a scalar super, or a sub
// whose type the super cannot contain (an array or object sub of a set, say) -- is an operand type
// error in OPA's words; nested inside an object such a pairing simply is not a subset.

import { operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet, keyOf } from '../core/value.js';

const NAME = 'object.subset';

/** Whether `sub` appears contiguously, in order, in `sup`: Knuth-Morris-Pratt over the elements' keys. */
function arrayContains(sup, sub) {
  if (sub.length === 0) return true;
  if (sub.length > sup.length) return false;
  const supKeys = sup.map(keyOf);
  const subKeys = sub.map(keyOf);
  const fallback = [0];
  for (let i = 1, len = 0; i < subKeys.length; i += 1) {
    while (len > 0 && subKeys[i] !== subKeys[len]) len = fallback[len - 1];
    if (subKeys[i] === subKeys[len]) len += 1;
    fallback.push(len);
  }
  for (let i = 0, len = 0; i < supKeys.length; i += 1) {
    while (len > 0 && supKeys[i] !== subKeys[len]) len = fallback[len - 1];
    if (supKeys[i] === subKeys[len]) len += 1;
    if (len === subKeys.length) return true;
  }
  return false;
}

/** Whether every element of the set `sub` is an element of the array `sup`, by value. */
function arrayContainsSet(sup, sub) {
  if (sub.size === 0) return true;
  const keys = new Set(sup.map(keyOf));
  for (const x of sub) if (!keys.has(keyOf(x))) return false;
  return true;
}

/**
 * Whether `sub` is a subset of `sup`, for values nested inside objects as well as at the top: objects
 * recurse, sets and array/set pairings test membership, arrays test contiguity, and everything else
 * (scalars, and pairings no subset relation covers) stands or falls by exact equality. The object
 * recursion runs on an explicit stack, so depth is bounded by memory, not the call stack.
 */
function isSubset(sup, sub) {
  const stack = [[sup, sub]];
  while (stack.length > 0) {
    const [a, b] = stack.pop();
    if (equal(a, b)) continue;
    if (isObject(a) && isObject(b)) {
      for (const [k, v] of b.entries()) {
        if (!a.has(k)) return false;
        stack.push([a.get(k), v]);
      }
    } else if (isSet(a) && isSet(b)) {
      for (const x of b) if (!a.has(x)) return false;
    } else if (isArray(a) && isArray(b)) {
      if (!arrayContains(a, b)) return false;
    } else if (isArray(a) && isSet(b)) {
      if (!arrayContainsSet(a, b)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function objectSubset([sup, sub]) {
  if (isObject(sup)) operandOf(NAME, 2, sub, 'object');
  else if (isSet(sup)) operandOf(NAME, 2, sub, 'set');
  else if (isArray(sup)) operandOf(NAME, 2, sub, 'array', 'set');
  else throw operandTypeError(NAME, 1, sup, 'object', 'set', 'array');
  return isSubset(sup, sub) ? true : undefined;
}

defineBuiltin(NAME, { fn: objectSubset });
