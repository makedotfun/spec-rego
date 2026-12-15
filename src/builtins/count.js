// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/aggregates.go) answers the number of elements of an array, object or set, and the number
// of runes of a string: a string's length in code points, never UTF-16 units, so an astral character counts once.
// Any other operand is the eval_type_error the catalogue's declaration gives, in the order array, object, set,
// string.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';

// L005-eval answers count inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) until this leaf lands;
// this module retires it there, so the evaluator's builtin-table path calls the function below.
SIMPLE_BUILTINS.delete('count');

function count([value]) {
  if (isArray(value)) return num(value.length);
  if (isObject(value) || isSet(value)) return num(value.size);
  if (isString(value)) return num([...value].length);
  throw operandTypeError('count', 1, value, 'array', 'object', 'set', 'string');
}

defineBuiltin('count', { fn: count });
