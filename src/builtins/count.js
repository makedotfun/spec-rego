// L043-count: count over arrays, objects, sets and strings. Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) is the length of an array, the size of an object or a set,
// and the number of runes (code points) of a string; anything else is the operand error naming the four types.
// L005-eval answers count inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until this
// leaf lands, counting a string's UTF-16 units and leaving a bad operand undefined; this module retires the
// name there, so the evaluator's builtin-table path calls the function below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

function count([value]) {
  if (isString(value)) return num(BigInt([...value].length));
  if (isArray(value)) return num(BigInt(value.length));
  if (isObject(value) || isSet(value)) return num(BigInt(value.size));
  throw operandTypeError('count', 1, value, 'array', 'object', 'set', 'string');
}

defineBuiltin('count', { fn: count });
