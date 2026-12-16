// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) answers the length of an array, the number of keys of an
// object, the size of a set, and for a string its length in runes (utf8.RuneCountInString), so a character
// outside the BMP counts once, not as its two UTF-16 units. Any other operand is refused with the catalogue's
// operand type error: operand 1 must be one of {array, object, set, string}.
//
// L005-eval answers count inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until
// this leaf lands, counting a string in UTF-16 units and leaving other operands undefined. This module
// retires the name there, so the evaluator's builtin-table path (output argument, strict errors and all)
// calls the function below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

function count([value]) {
  operandOf('count', 1, value, 'array', 'object', 'set', 'string');
  if (isArray(value)) return num(BigInt(value.length));
  if (isObject(value) || isSet(value)) return num(BigInt(value.size));
  return num(BigInt([...value].length));
}

defineBuiltin('count', { fn: count });
