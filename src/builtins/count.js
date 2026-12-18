// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) counts a string in runes, not bytes or UTF-16 units, so a
// character outside the BMP counts once; an array by its elements, an object by its keys and a set by its
// elements. Any other operand is the eval_type_error naming the four kinds it takes, in OPA's order.
//
// L005-eval answers `count` inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until this
// leaf lands, and that stopgap counts a string in UTF-16 units and leaves a wrong operand undefined. Registering
// the table entry alone would never be reached, so this module also retires the name from SIMPLE_BUILTINS: from
// then on the evaluator's builtin-table path (output argument, strict errors and all) calls the function below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

function count([value]) {
  operandOf('count', 1, value, 'array', 'object', 'set', 'string');
  if (isString(value)) return num(BigInt([...value].length));
  if (isArray(value)) return num(BigInt(value.length));
  return num(BigInt(value.size));
}

defineBuiltin('count', { fn: count });
