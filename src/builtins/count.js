// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) is the number of elements of an array or a set, the number
// of key/value pairs of an object, and the number of runes of a string. Runes are Unicode code points, not
// UTF-16 code units and not grapheme clusters: "😀" counts 1 and a letter with a combining mark counts 2, so
// a string is counted by spreading it, which iterates code points. Any other operand is refused in OPA's
// words, `count: operand 1 must be one of {array, object, set, string} but got <type>`, through
// core/operands.js; whether that error stops the query or only leaves the call undefined is the evaluator's
// business (DESIGN.md "Builtin errors").
//
// L005-eval answers `count` inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until
// this leaf lands, and that stopgap counts a string by its UTF-16 length and leaves a wrong operand quietly
// undefined even under strict builtin errors. Registering the table entry alone would never be reached, so
// this module also retires the name from SIMPLE_BUILTINS: from then on the evaluator's builtin-table path
// (output argument, strict errors and all) calls the function below, which is the form DESIGN.md "Builtins"
// gives a builtin.

import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

SIMPLE_BUILTINS.delete('count');

defineBuiltin('count', {
  fn: ([value]) => {
    const collection = operandOf('count', 1, value, 'array', 'object', 'set', 'string');
    if (isString(collection)) return num([...collection].length);
    if (isArray(collection)) return num(collection.length);
    return num(collection.size);
  },
});
