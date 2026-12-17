// L043-count: count over an array, an object, a set or a string. The answer is the number of
// elements, keys or members, and for a string the number of code points, as Go counts runes:
// an astral character is one, never the two UTF-16 units JavaScript stores it in. Anything else
// is the operand type error OPA raises, in its words and its order of the four types.
//
// L005-eval answers `count` inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a
// stopgap until this leaf lands, and that stopgap counts a string in UTF-16 units and lets a
// wrong operand pass silently. Registering the table entry alone would never be reached, so this
// module also retires the name from SIMPLE_BUILTINS, as L015-compare does for its six: from then
// on the evaluator's builtin-table path (output argument, strict errors and all) calls below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

defineBuiltin('count', {
  fn: ([value]) => {
    const operand = operandOf('count', 1, value, 'array', 'object', 'set', 'string');
    return num(isString(operand) ? [...operand].length : operand.length ?? operand.size);
  },
});
