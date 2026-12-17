// L043-count: count over arrays, objects, sets and strings (code points).
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';
import { isString, isArray } from '../core/value.js';

const LEAF = 'L043-count';

function countCodePoints(s) {
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xDC00 && next <= 0xDFFF) {
        i++;
      }
    }
    count++;
  }
  return count;
}

function count([x]) {
  operandOf('count', 1, x, 'array', 'object', 'set', 'string');
  if (isString(x)) {
    return num(countCodePoints(x));
  }
  if (isArray(x)) {
    return num(x.length);
  }
  return num(x.size);
}

defineBuiltin('count', { fn: count });
