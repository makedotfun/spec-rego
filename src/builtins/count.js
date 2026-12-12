// L043-count: count over arrays, objects, sets and strings (code points, as Go
// counts runes).

import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
for (const name of ['count']) SIMPLE_BUILTINS.delete(name);

defineBuiltin('count', {
  fn: ([value]) => {
    operandOf('count', 1, value, 'array', 'object', 'set', 'string');
    if (isString(value)) return num([...value].length);
    if (isArray(value)) return num(value.length);
    if (isObject(value) || isSet(value)) return num(value.size);
    return num(0);
  },
});
