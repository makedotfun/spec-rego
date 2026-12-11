// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// The count of a string is its number of code points (OPA counts runes, not UTF-16 units); of an array its
// length; of an object its keys; of a set its elements. Any other operand is refused in OPA's words.
//
// L005-eval answers `count` inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until
// this leaf lands, and that stopgap counts a string by UTF-16 units. Registering the table entry alone
// would never be reached, so this module also retires the name from SIMPLE_BUILTINS: from then on the
// evaluator's builtin-table path (output argument, strict errors and all) calls the function below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

function count([v], { name }) {
  operandOf(name, 1, v, 'array', 'object', 'set', 'string');
  if (isString(v)) return num(String([...v].length));
  if (isArray(v)) return num(String(v.length));
  if (isObject(v)) return num(String(v.size));
  if (isSet(v)) return num(String(v.size));
  return num('0');
}

defineBuiltin('count', { fn: count });
