// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) is the number of elements of an array, object or set, and the
// number of runes (code points, never UTF-16 units) of a string. Any other operand is the eval_type_error
// `count: operand 1 must be one of {array, object, set, string} but got <type>`; whether that error stops the
// query or only leaves the call undefined is the evaluator's strict switch, never this function's.
//
// L005-eval answers `count` inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until this
// leaf lands, and that stopgap counts a string's UTF-16 units and leaves a wrong operand undefined even under
// strict errors. Registering the table entry alone would never be reached, so this module also retires the name
// from SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output argument, strict errors and all)
// calls the function below, which is the form DESIGN.md "Builtins" gives a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

function count([value]) {
  if (isString(value)) return num([...value].length);
  if (isArray(value)) return num(value.length);
  if (isObject(value) || isSet(value)) return num(value.size);
  throw operandTypeError('count', 1, value, 'array', 'object', 'set', 'string');
}

defineBuiltin('count', { fn: count });
