// L046-sort: sort, over an array or a set. OPA's builtinSort answers an array of the operand's
// elements in ast.Compare order, the total order core/value.js's compare() already is: by type
// first (null, boolean, number, string, array, object, set), then within the type. A set operand
// iterates in that order already; an array is sorted with a stable sort, so elements that compare
// equal (1 and 1.0, say) keep the order they were written in. Anything else is the operand type
// error OPA raises, in its words.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare } from '../core/value.js';

defineBuiltin('sort', {
  fn: ([value]) => arrayOf([...operandOf('sort', 1, value, 'array', 'set')].sort(compare)),
});
