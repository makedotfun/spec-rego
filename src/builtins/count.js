// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go builtinCount): the length of an array, the number of keys of an object, the
// number of elements of a set, and for a string the number of runes (code points), never UTF-16 units. Any other
// operand is an eval_type_error in OPA's words.
//
// L005-eval answers this name inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until
// this leaf lands, and that stopgap counts a string by UTF-16 units and leaves a wrong operand undefined even
// under strict. Registering the table entry alone would never be reached, so this module also retires the name
// from SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output argument, strict errors and
// all) calls the function below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

function count([value]) {
  operandOf('count', 1, value, 'array', 'object', 'set', 'string');
  if (isString(value)) return num([...value].length);
  if (isArray(value)) return num(value.length);
  return num(value.size);
}

SIMPLE_BUILTINS.delete('count');
defineBuiltin('count', { fn: count });
