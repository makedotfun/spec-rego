// L043-count: `count` over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count builtin (topdown/builtins.go: builtinCount) takes one operand of any of the four collection
// types and answers its size as a number: an array's elements, an object's keys, a set's elements, and for a
// string its runes — Go's utf8.RuneCountInString, so code points, never bytes and never UTF-16 units: an astral
// character is one, a combining mark is its own, and a ZWJ sequence counts each of its code points. A JS
// string's iterator walks code points the same way, so counting its steps is the rune count of the well-formed
// strings DESIGN.md "Values" promises. Any other operand type is refused in OPA's words by core/operands.js:
// `count: operand 1 must be one of {array, object, set, string} but got <type>`, an eval_type_error the
// evaluator sets aside or, strict, throws (DESIGN.md "Builtin errors"). A literal of a wrong type never gets
// here: the catalogue declares the operand `any<string, array[any], object[any: any], set[any]>`, so the type
// checker refuses it at compile time, as OPA's does.
//
// L005-eval answers `count` inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until
// this leaf lands, and that stopgap counts a string by UTF-16 units and leaves a wrong-typed operand silently
// undefined, strict or not. Registering the table entry alone would never be reached, so this module also
// retires `count` from SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output argument,
// strict errors and all) calls the function below, which is the form DESIGN.md "Builtins" gives a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

function countOf(value) {
  if (isString(value)) {
    let n = 0;
    const codePoints = value[Symbol.iterator]();
    while (!codePoints.next().done) n += 1;
    return n;
  }
  if (isArray(value)) return value.length;
  return value.size;
}

defineBuiltin('count', {
  fn: ([value]) => num(countOf(operandOf('count', 1, value, 'array', 'object', 'set', 'string'))),
});
