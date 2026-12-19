// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// OPA's array.reverse (topdown/builtins.go: builtinArrayReverse) answers the array's elements in the
// opposite order, the elements themselves untouched. OPA's array.flatten (builtinArrayFlatten) answers
// the array with every nested array opened up, however deep: only arrays are opened, so an object or a
// set inside stands as one element, and an empty nested array contributes nothing. Both build a new
// frozen array (core/value.js arrayOf); the operand is never changed. The flattening walk is iterative,
// so a deeply nested array is bounded by memory, not by the call stack. Any other operand is refused in
// OPA's words, `array.reverse: operand 1 must be array but got <type>`, through core/operands.js;
// whether that error stops the query or only leaves the call undefined is the evaluator's business
// (DESIGN.md "Builtin errors").
//
// The evaluator answers some builtins inside itself as a stopgap until their leaf lands
// (eval/eval/builtins.js SIMPLE_BUILTINS, as count was before L043-count). Registering the table entry
// alone would never be reached for a name the stopgap holds, so this module also retires both names
// from SIMPLE_BUILTINS -- a no-op for a name it does not hold -- and from then on the evaluator's
// builtin-table path (output argument, strict errors and all) calls the functions below, which is the
// form DESIGN.md "Builtins" gives a builtin.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

SIMPLE_BUILTINS.delete('array.reverse');
SIMPLE_BUILTINS.delete('array.flatten');

defineBuiltin('array.reverse', {
  fn: ([value]) => arrayOf([...operandOf('array.reverse', 1, value, 'array')].reverse()),
});

defineBuiltin('array.flatten', {
  fn: ([value]) => {
    const out = [];
    const stack = [operandOf('array.flatten', 1, value, 'array')];
    const next = [0];
    while (stack.length > 0) {
      const top = stack.length - 1;
      const array = stack[top];
      if (next[top] >= array.length) {
        stack.pop();
        next.pop();
        continue;
      }
      const element = array[next[top]++];
      if (isArray(element)) {
        stack.push(element);
        next.push(0);
      } else {
        out.push(element);
      }
    }
    return arrayOf(out);
  },
});
