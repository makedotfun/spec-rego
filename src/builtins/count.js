// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) answers the length of an array, the number of keys of an
// object, the size of a set, and for a string its length in runes: Unicode code points, so a combining mark
// counts apart from its base and an astral character counts once, as Go's utf8.RuneCountInString does.
// Anything else is refused with the operand error in OPA's words, the types in OPA's order. Whether that
// error stops the query or only leaves the call undefined is the evaluator's business, never this file's:
// the builtin always throws, and an undefined argument never reaches it.
//
// L005-eval answers this name inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap
// until this leaf lands, and that stopgap counts a string in UTF-16 units and leaves a wrong operand
// undefined even in strict mode. Registering the table entry alone would never be reached, so this module
// also retires the name from SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output
// argument, strict errors and all) calls the function below, which is the form DESIGN.md "Builtins" gives
// a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

defineBuiltin('count', {
  fn: ([value]) => {
    operandOf('count', 1, value, 'array', 'object', 'set', 'string');
    switch (typeName(value)) {
      case 'array':
        return num(value.length);
      case 'string':
        return num([...value].length);
      default:
        return num(value.size);
    }
  },
});
