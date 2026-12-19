// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) is the number of elements of an array or set, the number of
// key/value pairs of an object, and the number of code points (Go runes) of a string. Any other operand is the
// eval_type_error `count: operand 1 must be one of {array, object, set, string} but got <type>`.

import { operandOf } from '../core/operands.js';
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet } from '../core/value.js';

function count([value]) {
  operandOf('count', 1, value, 'array', 'object', 'set', 'string');
  if (isArray(value)) return num(value.length);
  if (isObject(value) || isSet(value)) return num(value.size);
  return num([...value].length);
}

defineBuiltin('count', { fn: count });
