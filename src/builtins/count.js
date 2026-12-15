// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/aggregates.go builtinCount: one operand, a string (counted in runes, not bytes or UTF-16 units),
// an array (its length), an object (its entries) or a set (its elements); anything else is the type error
// `count: operand must be one of {string, array, object, set} but got <type>`, positions counting from 1. The
// count never fails over a countable operand.
//
// L005-eval answers `count` inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until this
// leaf lands, and that stopgap counts a string in UTF-16 code units (wrong astral characters) and never raises the
// operand's type error. Registering the table entry alone would never be reached, so this module also retires
// `count` from SIMPLE_BUILTINS: from then on the evaluator's builtin-table path calls the function below, which is
// the form DESIGN.md "Builtins" gives a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

defineBuiltin('count', {
  fn: ([v]) => {
    if (isString(v)) return num(BigInt([...v].length));
    if (isArray(v)) return num(BigInt(v.length));
    if (isObject(v) || isSet(v)) return num(BigInt(v.size));
    throw operandTypeError('count', 1, v, 'array', 'object', 'set', 'string');
  },
});
