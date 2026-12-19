// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) is the length of an array, the size of an object or a set, and
// for a string the count of its runes (utf8.RuneCountInString): code points, not UTF-16 units, bytes or grapheme
// clusters, so a combining mark counts apart from its base. Rego strings here are well-formed (DESIGN.md
// "Values"), so counting the string iterator's code points is counting Go's runes. Any other operand (null, a
// boolean, a number) is refused with eval_type_error naming the four types in OPA's order; whether that error
// stops the query or only leaves the call undefined is the evaluator's business (DESIGN.md "Builtin errors").
//
// L005-eval answers this name inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until this
// leaf lands, and that stopgap counts a string's UTF-16 units and leaves a wrong operand undefined instead of
// erroring. Registering the table entry alone would never be reached, so this module also retires the name from
// SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output argument, strict errors and all) calls
// the function below, which is the form DESIGN.md "Builtins" gives a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

// The count of `s`'s code points: a code point past the BMP takes two UTF-16 units, every other one.
function codePoints(s) {
  let n = 0;
  for (let i = 0; i < s.length; i += s.codePointAt(i) > 0xffff ? 2 : 1) n += 1;
  return n;
}

function count([value]) {
  operandOf('count', 1, value, 'array', 'object', 'set', 'string');
  if (isString(value)) return num(BigInt(codePoints(value)));
  if (isArray(value)) return num(BigInt(value.length));
  return num(BigInt(value.size));
}

defineBuiltin('count', { fn: count });
