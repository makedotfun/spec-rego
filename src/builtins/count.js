// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count answers the length of an array, the size of an object or a set, and for a string the number of
// Unicode code points in it (Go counts runes): a character above the basic multilingual plane counts once,
// not as the two UTF-16 units a JavaScript string holds it as, which is what [...v] iterates. L005-eval
// answers the name inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) until this leaf lands, and
// its stopgap counts a string by UTF-16 units; this module retires the name there, so the evaluator's
// builtin-table path calls the function below, operand refusal and strict errors included.
//
// An operand of any other type is refused in OPA's words by core/operands.js.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

defineBuiltin('count', {
  fn: ([v]) => {
    operandOf('count', 1, v, 'array', 'object', 'set', 'string');
    if (isString(v)) return num(BigInt([...v].length));
    if (isArray(v)) return num(BigInt(v.length));
    return num(BigInt(v.size));
  },
});
