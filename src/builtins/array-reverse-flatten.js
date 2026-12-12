// L048-array-reverse-flatten: array.reverse, array.flatten (one level).
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';
import { arrayOf } from '../core/value.js';

defineBuiltin('array.reverse', {
  fn: ([arr]) => {
    operandOf('array.reverse', 1, arr, 'array');
    return arrayOf([...arr].reverse());
  },
});

defineBuiltin('array.flatten', {
  fn: ([arr]) => {
    operandOf('array.flatten', 1, arr, 'array');
    const out = [];
    for (const el of arr) {
      if (Array.isArray(el)) out.push(...el);
      else out.push(el);
    }
    return arrayOf(out);
  },
});
