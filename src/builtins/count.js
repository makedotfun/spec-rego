// L043-count: count over arrays, objects, sets and strings (code points).
//
// OPA's builtinCount (topdown/builtins.go) answers the length of an array, the number of keys of an
// object, the size of a set, and for a string its number of runes (utf8.RuneCountInString), which in
// JavaScript is the number of code points: spreading a string iterates code points, so an astral
// character counts once and a combining mark counts as its own. Any other operand is refused with
// OPA's operand type error, the expected types in OPA's order {array, object, set, string}.

import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';

function count([v]) {
  if (isString(v)) return num([...v].length);
  if (isArray(v)) return num(v.length);
  if (isObject(v) || isSet(v)) return num(v.size);
  throw operandTypeError('count', 1, v, 'array', 'object', 'set', 'string');
}

defineBuiltin('count', { fn: count });
