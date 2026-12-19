// L043 w2: count.
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet } from '../core/value.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';

// Count of elements in an array, object or set, or of code points
// (runes) in a string, matching OPA. Any other operand type is an
// operand error.
defineBuiltin('count', {
  fn: ([value]) => {
    operandOf('count', 1, value, 'array', 'object', 'set', 'string');
    if (typeof value === 'string') {
      // Array.from iterates code points, so astral characters and
      // other surrogate pairs count once, not per UTF-16 unit.
      return num(Array.from(value).length);
    }
    if (isArray(value)) {
      return num(value.length);
    }
    if (isObject(value) || isSet(value)) {
      return num(value.size);
    }
    // Unreachable: operandOf above rejects every other type.
    return num(0);
  },
});
