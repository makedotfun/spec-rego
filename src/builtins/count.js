// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's builtinCount (topdown/aggregates.go) answers an array's length, an object's or a set's number of
// entries (equal keys or elements are one, as core/value.js already holds them), and a string's rune count
// (utf8.RuneCountInString): Unicode code points, never UTF-16 units, so an astral character is one and a
// combining mark is its own. Any other operand is refused in OPA's words, `count: operand 1 must be one of
// {array, object, set, string} but got <type>`; whether that error stops the query (strict) or only leaves
// the call undefined is the evaluator's business, so this always throws it (DESIGN.md "Errors").
//
// Values here are well-formed strings (DESIGN.md "Values": a lone surrogate escape in JSON reads as U+FFFD),
// so counting code points is exact. Should a lone surrogate ever arrive, it counts as one, as Go counts each
// invalid UTF-8 byte as one rune.
//
// L005-eval answers this name inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until
// this leaf lands, and that stopgap counts UTF-16 units and leaves a bad operand silently undefined.
// Registering the table entry alone would never be reached, so this module also retires the name from
// SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output argument, strict errors and all)
// calls the function below, which is the form DESIGN.md "Builtins" gives a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

// The number of Unicode code points in `s`: a surrogate pair is one, every other code unit is one.
function codePoints(s) {
  let n = 0;
  for (let i = 0; i < s.length; i += s.codePointAt(i) > 0xffff ? 2 : 1) n += 1;
  return n;
}

function count([value]) {
  operandOf('count', 1, value, 'array', 'object', 'set', 'string');
  if (isString(value)) return num(codePoints(value));
  if (isArray(value)) return num(value.length);
  return num(value.size);
}

defineBuiltin('count', { fn: count });
