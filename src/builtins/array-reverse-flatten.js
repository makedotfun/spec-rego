// L048 w2: array.reverse and array.flatten builtins.
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';
import { operandOf } from '../core/operands.js';

defineBuiltin('array.reverse', {
  fn: ([arr]) => {
    operandOf('array.reverse', 1, arr, 'array');
    return arrayOf([...arr].reverse());
  },
});

// array.flatten recursively splices nested arrays into the result in
// order. Only arrays are spliced: sets and objects nested inside are
// elements of the result, exactly as scalars are. The walk is iterative
// (an explicit stack, each array pushed back to front) so deeply nested
// input cannot overflow the call stack.
function pushReversed(stack, arr) {
  for (let i = arr.length - 1; i >= 0; i -= 1) {
    stack.push(arr[i]);
  }
}

defineBuiltin('array.flatten', {
  fn: ([arr]) => {
    operandOf('array.flatten', 1, arr, 'array');
    const out = [];
    const stack = [];
    pushReversed(stack, arr);
    while (stack.length > 0) {
      const item = stack.pop();
      if (isArray(item)) {
        pushReversed(stack, item);
      } else {
        out.push(item);
      }
    }
    return arrayOf(out);
  },
});
