// L043-count: count over arrays, objects, sets and strings (code points).
// OPA's count (topdown/aggregates.go): returns the length of an array, number of entries in an
// object or set, or number of Unicode code points (runes) in a string. Retires the stopgap
// 'count' entry from SIMPLE_BUILTINS so the evaluator calls this implementation directly.

import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

SIMPLE_BUILTINS.delete('count');

function builtinCount([raw]) {
  const val = operandOf('count', 1, raw, 'array', 'object', 'set', 'string');
  if (isArray(val)) return num(val.length);
  if (isString(val)) return num(Array.from(val).length);
  return num(val.size);
}

defineBuiltin('count', { fn: builtinCount });
