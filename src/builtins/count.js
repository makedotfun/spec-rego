// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's count (topdown/builtins.go: builtinCount) is the number of elements of an array or a set, the number of
// keys of an object, and for a string the number of runes: utf8.RuneCountInString, so code points, never UTF-16
// code units or bytes. An astral character is one, a combining mark is its own, and a lone surrogate -- the
// JavaScript string's invalid UTF-8, which Go decodes as one U+FFFD rune -- is one; iterating a string yields
// exactly those units, a surrogate pair as the single code point it spells. The count is shallow: a nested
// collection is one element, however much it holds, and a set or object has already dropped its duplicates.
//
// Any other operand -- null, a boolean, a number -- is the core operand type error under the name `count`, in
// OPA's order of the accepted types: `count: operand 1 must be one of {array, object, set, string} but got
// number`. Whether that error stops the query or only leaves the call undefined is the evaluator's business.
//
// L005-eval answers `count` inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until this
// leaf lands, and that stopgap counts a string in UTF-16 units and leaves a wrong operand silently undefined.
// Registering the table entry alone would never be reached, so this module also retires the name from
// SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output argument, strict errors and all)
// calls the function below, which is the form DESIGN.md "Builtins" gives a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

SIMPLE_BUILTINS.delete('count');

/** count(x): elements, keys, or runes, as the header says; a wrong type throws the operand type error. */
function count([x]) {
  const v = operandOf('count', 1, x, 'array', 'object', 'set', 'string');
  if (isString(v)) return num([...v].length);
  if (isArray(v)) return num(v.length);
  return num(v.size); // an object or a set: its keys, or its elements
}

defineBuiltin('count', { fn: count });
