// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) is the length of an array, the number of keys of an object,
// the number of elements of a set, and the number of runes of a string. Any other operand is refused with
// eval_type_error `count: operand 1 must be one of {array, object, set, string} but got <type>`, the order
// OPA's own message lists them in. A string's runes are its code points: spreading a string iterates code
// points, a surrogate pair counting once, as Go's utf8.RuneCountInString counts it.

import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';

function count([value]) {
  if (isString(value)) return num([...value].length);
  if (isArray(value)) return num(value.length);
  if (isObject(value) || isSet(value)) return num(value.size);
  throw operandTypeError('count', 1, value, 'array', 'object', 'set', 'string');
}

defineBuiltin('count', { fn: count });
