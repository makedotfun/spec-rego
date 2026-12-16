// L043-count: count over arrays, objects, sets and strings (code points).
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';
import { isString, isArray } from '../core/value.js';

const LEAF = 'L043-count';

function count([x]) {
  operandOf('count', 1, x, 'array', 'object', 'set', 'string');
  if (isString(x)) {
    return num([...x].length);
  }
  if (isArray(x)) {
    return num(x.length);
  }
  return num(x.size);
}

defineBuiltin('count', { fn: count });
