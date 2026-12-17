// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/aggregates.go (builtinCount): an array, object or set counts its members; a string counts its
// Unicode code points (runes), not its bytes or UTF-16 units; anything else is the operand type error naming
// {array, object, set, string}. Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md).
// The evaluator of L005-eval answers `count` itself until this leaf lands (SIMPLE_BUILTINS); like L038-arith, this
// module retires the name there so the evaluator's builtin-table path calls the function below.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { num } from '../core/number.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

SIMPLE_BUILTINS.delete('count');

function countOf(value) {
  if (isString(value)) return num(BigInt(Array.from(value).length));
  if (isArray(value)) return num(BigInt(value.length));
  if (isObject(value) || isSet(value)) return num(BigInt(value.size));
  throw operandTypeError('count', 1, value, 'array', 'object', 'set', 'string');
}

defineBuiltin('count', { fn: ([value]) => countOf(value) });
