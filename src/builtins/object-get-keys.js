// L050-object-get-keys: object.get (a key or a path), object.keys. Semantics are OPA v1.23.0's.
//
// object.get(obj, key, default) answers the value stored under key, or default when obj holds no such key; a
// stored false or null is a value, not a miss. An array second operand is never a key: it is a path, walked
// one element at a time from obj, so an array key itself is reached as the one-element path [[...]]. The
// empty path answers obj whole. Each step is OPA's generic value lookup (ast.Value Get, the step a ref
// takes): an object answers the value under the element as a key of any type, matched by value; an array
// answers the element at the element as an index, only when it is an integer number written without an
// exponent (1 and 1.0 index, 1e0, 1.5, -1 and "0" do not) and in range; a set answers the element itself
// when it holds it, as written in the path; a scalar answers nothing. Any miss along the path — a missing
// key, an index out of range, a step into a scalar — answers default whole, however much path remains.
//
// Operand 1 of both builtins must be an object, checked before any lookup (even an empty path): anything
// else is eval_type_error `object.get: operand 1 must be object but got <type>` (likewise object.keys),
// which the evaluator makes fatal only under strict builtin errors. Key, path elements and default are any
// value and are never refused. object.keys(obj) is the set of obj's keys, each as stored, in OPA's order
// when enumerated; the empty object answers the empty set.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, isSet, setOf } from '../core/value.js';

// The index an array step takes for `key`, or -1 for no step. The number's text must be a plain integer
// with at most a zero fraction — "1", "1.0" and "-0" step, "1e0" and "1.5" do not — and the index must lie
// inside the array, so a long run of digits is out of range without ever being read as a number.
const INDEX_TEXT = /^(-?[0-9]+)(?:\.0+)?$/;

function arrayIndex(key, length) {
  const match = isNumber(key) ? INDEX_TEXT.exec(key.text) : null;
  if (match === null || match[1].replace('-', '').length > 10) return -1;
  const index = Number(match[1]);
  return index >= 0 && index < length ? index : -1;
}

// One path step into `value` under `key`: the value found, or undefined for a miss (no Rego value is
// undefined, so a stored null or false still reads as found).
function step(value, key) {
  if (isObject(value)) return value.get(key);
  if (isArray(value)) {
    const index = arrayIndex(key, value.length);
    return index >= 0 ? value[index] : undefined;
  }
  if (isSet(value)) return value.has(key) ? key : undefined;
  return undefined;
}

function objectGet([object, key, fallback]) {
  operandOf('object.get', 1, object, 'object');
  if (!isArray(key)) {
    const found = object.get(key);
    return found === undefined ? fallback : found;
  }
  let current = object;
  for (const element of key) {
    current = step(current, element);
    if (current === undefined) return fallback;
  }
  return current;
}

function objectKeys([object]) {
  operandOf('object.keys', 1, object, 'object');
  return setOf(object.keys());
}

defineBuiltin('object.get', { fn: objectGet });
defineBuiltin('object.keys', { fn: objectKeys });
